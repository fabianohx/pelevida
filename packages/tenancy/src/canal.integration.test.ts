import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	canalConectado,
	canalPorNumero,
	conectarCanalOficial,
	conectarCanalQr,
	contabilizarEnvio,
	estadoDoCanal,
	guardarPareamento,
	hashDoTexto,
	lerCanais,
	lerPareamento,
	lerSaidas,
	lerTextoDeRiscoAtual,
	marcarConectado,
	processarResposta,
	publicarTextoDeRisco,
	registrarEnvio,
	registrarEvento,
	registrarSaida,
	saidasDoDia,
	suspenderCanal,
} from "./canal-repo";
import { clinicaDaReferencia, registrarReferencia } from "./external-refs";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Os canais contra o banco.
 *
 * O arquivo existe por um `check` e um gatilho, não pelo CRUD: **canal de QR
 * sem aceite de risco não vira linha**, e **`opted_out_at` não volta a ser
 * nulo**. Os dois são a diferença entre uma regra que o código respeita e uma
 * que o banco impõe — e código muda de mão, banco não.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_canal";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let tenantId: string;
let cliente: string;
let usuario: string;

const TEXTO_V1 =
	"O WhatsApp não autoriza este tipo de conexão. Se o número for bloqueado, ele não é " +
	"recuperado — nem por nós, nem pelo WhatsApp. Os contatos que sua clínica tem nesse número " +
	"se perdem junto.";

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin);
	await sql`create database ${sql.id(NOME)}`.execute(admin);

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shard = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 6 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-canal', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	const provisionada = await provisionTenant({ name: "Clínica" }, "shard-canal", {
		control,
		shardFor: () => shard,
	});
	clinica = provisionada.schema;
	tenantId = provisionada.tenantId;

	const u = await sql<{ id: string }>`
		insert into users (email, password_hash, name)
		values ('dono@exemplo.test', 'x', 'Dona') returning id
	`.execute(control);
	usuario = u.rows[0]?.id as string;

	cliente = await naClinica(async (tx) => {
		const { rows } = await sql<{ id: string }>`
			insert into clients (name, phone_e164) values ('Marina', '+5562999990000') returning id
		`.execute(tx);
		return rows[0]?.id as string;
	});

	/**
	 * O texto de risco é publicado uma vez, aqui, e nunca limpo entre os testes:
	 * a tabela é somente inserção, e um `beforeEach` que a esvaziasse estaria
	 * testando um banco que não é o de produção.
	 */
	await naClinica((tx) => publicarTextoDeRisco(tx, 1, TEXTO_V1));
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

beforeEach(async () => {
	await naClinica(async (tx) => {
		await sql`delete from channels`.execute(tx);
		await sql`delete from optout_requests`.execute(tx);
		await sql`alter table clients disable trigger clients_optout_permanente`.execute(tx);
		await sql`update clients set opted_out_at = null`.execute(tx);
		await sql`alter table clients enable trigger clients_optout_permanente`.execute(tx);
	});
});

describe("o aceite de risco é do banco, não da tela", () => {
	/**
	 * O critério da tarefa, e o motivo de o `check` existir. A tela pode ter um
	 * bug, um script pode inserir direto, uma migração pode copiar dados. O
	 * `check` sobrevive aos três.
	 */
	it("o banco recusa canal de QR sem aceite", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into channels (kind, phone_e164, status)
					values ('whatsapp_qr', '+5562988887777', 'connecting')
				`.execute(tx),
			),
		).rejects.toThrow(/channels_qr_exige_aceite/);
	});

	/** Aceite pela metade também não passa: sem IP, sem versão, sem hash. */
	it("o banco recusa aceite incompleto", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into channels (kind, phone_e164, status, risk_ack_at, risk_ack_by)
					values ('whatsapp_qr', '+5562988887777', 'connecting', now(), ${usuario})
				`.execute(tx),
			),
		).rejects.toThrow(/channels_qr_exige_aceite/);
	});

	/** O canal oficial não tem esse risco, e por isso não paga esse pedágio. */
	it("o canal oficial entra sem aceite", async () => {
		const id = await naClinica((tx) =>
			conectarCanalOficial(tx, { telefone: "+5562988886666", secretRef: "sm://meta" }),
		);
		expect(id).toBeTruthy();
	});

	it("grava quem aceitou, de onde, e o hash do texto exato", async () => {
		const { canal, texto } = await naClinica(async (tx) => {
			const atual = await lerTextoDeRiscoAtual(tx);
			const criado = await conectarCanalQr(tx, {
				telefone: "+5562988885555",
				aceite: { userId: usuario, ip: "191.30.10.7" },
			});
			return { canal: criado, texto: atual };
		});

		const linha = await naClinica(async (tx) => {
			const { rows } = await sql<{
				risk_ack_by: string;
				risk_ack_ip: string;
				risk_text_version: number;
				risk_text_hash: Buffer;
			}>`
				select risk_ack_by, host(risk_ack_ip) as risk_ack_ip, risk_text_version, risk_text_hash
				from channels where id = ${canal.id}
			`.execute(tx);
			return rows[0];
		});

		expect(linha?.risk_ack_by).toBe(usuario);
		expect(linha?.risk_ack_ip).toBe("191.30.10.7");
		expect(linha?.risk_text_version).toBe(texto?.versao);
		/** O hash é do texto **daquela versão**, não de "o texto atual". */
		expect(
			Buffer.from(linha?.risk_text_hash as Buffer).equals(hashDoTexto(texto?.corpo as string)),
		).toBe(true);
	});

	/**
	 * Um texto de risco editado depois do aceite prova o que quisermos que ele
	 * prove, que é o mesmo que não provar nada.
	 */
	it("o texto de risco não pode ser editado nem apagado", async () => {
		await expect(
			naClinica((tx) => sql`update risk_texts set body = 'inofensivo'`.execute(tx)),
		).rejects.toThrow(/somente inserção/);
		await expect(naClinica((tx) => sql`delete from risk_texts`.execute(tx))).rejects.toThrow(
			/somente inserção/,
		);
	});

	it("uma versão nova não mexe no aceite antigo", async () => {
		const aceita = await naClinica(async (tx) => {
			const antes = await lerTextoDeRiscoAtual(tx);
			await conectarCanalQr(tx, {
				telefone: "+5562988884444",
				aceite: { userId: usuario, ip: "191.30.10.7" },
			});
			return antes?.versao as number;
		});

		await naClinica((tx) => publicarTextoDeRisco(tx, aceita + 1, `${TEXTO_V1} Texto revisado.`));

		const canais = await naClinica((tx) => lerCanais(tx));
		expect(canais[0]?.versaoDoTextoAceito).toBe(aceita);
		const atual = await naClinica((tx) => lerTextoDeRiscoAtual(tx));
		expect(atual?.versao).toBe(aceita + 1);
	});
});

describe("a rampa lida do banco", () => {
	it("zera as enviadas quando vira o dia, sem depender de job", async () => {
		const id = await naClinica(async (tx) => {
			const c = await conectarCanalOficial(tx, {
				telefone: "+5562988883333",
				secretRef: "sm://x",
			});
			await sql`
				update channels set sent_today = 180, sent_today_on = current_date - 1 where id = ${c}
			`.execute(tx);
			return c;
		});

		const estado = await naClinica((tx) => estadoDoCanal(tx, id));
		expect(estado?.enviadasHoje).toBe(0);
	});

	it("conta o envio de hoje e sobrescreve a contagem de ontem", async () => {
		const id = await naClinica(async (tx) => {
			const c = await conectarCanalOficial(tx, {
				telefone: "+5562988882222",
				secretRef: "sm://x",
			});
			await sql`
				update channels set sent_today = 180, sent_today_on = current_date - 1 where id = ${c}
			`.execute(tx);
			return c;
		});

		expect(await naClinica((tx) => contabilizarEnvio(tx, id))).toBe(1);
		expect(await naClinica((tx) => contabilizarEnvio(tx, id))).toBe(2);
	});

	/**
	 * Duas mensagens saindo ao mesmo tempo lendo o mesmo contador contariam uma.
	 * A barreira força o entrelaçamento de verdade: sem `for update`, as duas
	 * leem o mesmo número e o canal passa do limite achando que não passou.
	 */
	it("dois envios simultâneos contam dois", async () => {
		const id = await naClinica((tx) =>
			conectarCanalOficial(tx, { telefone: "+5562988881111", secretRef: "sm://x" }),
		);

		let abrir!: () => void;
		const porta = new Promise<void>((r) => {
			abrir = r;
		});
		let prontos = 0;
		const chegou = () => {
			prontos += 1;
			if (prontos === 2) abrir();
			return porta;
		};

		await Promise.all([
			naClinica(async (tx) => {
				await sql`select 1`.execute(tx);
				await chegou();
				return contabilizarEnvio(tx, id);
			}),
			naClinica(async (tx) => {
				await sql`select 1`.execute(tx);
				await chegou();
				return contabilizarEnvio(tx, id);
			}),
		]);

		const estado = await naClinica((tx) => estadoDoCanal(tx, id));
		expect(estado?.enviadasHoje).toBe(2);
	});

	it("canal suspenso aparece como suspenso para o adaptador", async () => {
		const id = await naClinica(async (tx) => {
			const c = await conectarCanalOficial(tx, {
				telefone: "+5562988880000",
				secretRef: "sm://x",
			});
			await suspenderCanal(tx, c, "O WhatsApp desconectou este número.", true);
			return c;
		});

		const estado = await naClinica((tx) => estadoDoCanal(tx, id));
		expect(estado?.suspenso).toBe(true);
	});
});

describe("a saída da cliente", () => {
	it("registra o pedido e desliga na mesma transação", async () => {
		const quando = await naClinica((tx) =>
			registrarSaida(tx, {
				clientId: cliente,
				canal: "whatsapp_qr",
				telefone: "+5562999990000",
				corpo: "PARE",
			}),
		);

		expect(quando).toBeInstanceOf(Date);
		const saidas = await naClinica((tx) => lerSaidas(tx));
		expect(saidas).toHaveLength(1);
		expect(saidas[0]?.corpo).toBe("PARE");
		expect(saidas[0]?.desligadaEm).not.toBeNull();
	});

	/**
	 * O critério: `opted_out_at` **nunca** volta a ser nulo. A regra vivia em
	 * código; aqui é gatilho, e nenhuma tela, script ou importação a desfaz.
	 */
	it("o banco recusa reativar quem pediu para sair", async () => {
		await naClinica((tx) =>
			registrarSaida(tx, {
				clientId: cliente,
				canal: "whatsapp_qr",
				telefone: "+5562999990000",
				corpo: "PARE",
			}),
		);

		await expect(
			naClinica((tx) =>
				sql`update clients set opted_out_at = null where id = ${cliente}`.execute(tx),
			),
		).rejects.toThrow(/não volta a ser nulo/);
	});

	/** A data do **primeiro** pedido é a que vale; "PARE" repetido não a reescreve. */
	it("o segundo pedido não move a data do primeiro", async () => {
		const primeira = await naClinica((tx) =>
			registrarSaida(tx, {
				clientId: cliente,
				canal: "whatsapp_qr",
				telefone: "+5562999990000",
				corpo: "PARE",
			}),
		);
		const segunda = await naClinica((tx) =>
			registrarSaida(tx, {
				clientId: cliente,
				canal: "whatsapp_cloud",
				telefone: "+5562999990000",
				corpo: "já pedi pra parar",
			}),
		);

		expect(segunda.getTime()).toBe(primeira.getTime());
		/** Mas os dois pedidos ficam registrados: o segundo é a prova da falha. */
		expect(await naClinica((tx) => lerSaidas(tx))).toHaveLength(2);
	});

	it("a saída vale nos dois canais", async () => {
		await naClinica((tx) =>
			registrarSaida(tx, {
				clientId: cliente,
				canal: "whatsapp_cloud",
				telefone: "+5562999990000",
				corpo: "sair",
			}),
		);

		const desligada = await naClinica(async (tx) => {
			const { rows } = await sql<{ opted_out_at: Date | null }>`
				select opted_out_at from clients where id = ${cliente}
			`.execute(tx);
			return rows[0]?.opted_out_at;
		});
		expect(desligada).not.toBeNull();

		const porCanal = await naClinica((tx) => saidasDoDia(tx, new Date()));
		expect(porCanal.whatsapp_cloud).toBe(1);
	});
});

describe('"PARE" resolvido no ciclo da mensagem', () => {
	/**
	 * O critério: a saída acontece **quando a mensagem chega**, não na varredura
	 * da noite. Deixar para a noite significaria uma noite inteira de mensagens
	 * saindo depois de a pessoa ter pedido para parar.
	 */
	it.each([
		["whatsapp_cloud", "PARE"],
		["whatsapp_qr", "não quero mais receber"],
		["whatsapp_cloud", "  sair  "],
		["whatsapp_qr", "me tira dessa lista"],
	])("%s: %s desliga na hora", async (canal, texto) => {
		const r = await naClinica((tx) =>
			processarResposta(tx, { telefone: "+5562999990000", texto, canal }),
		);

		expect(r.saiu).toBe(true);
		expect(r.responder).toMatch(/não vai mais receber/);

		const desligada = await naClinica(async (tx) => {
			const { rows } = await sql<{ opted_out_at: Date | null }>`
				select opted_out_at from clients where id = ${cliente}
			`.execute(tx);
			return rows[0]?.opted_out_at;
		});
		expect(desligada).not.toBeNull();
	});

	it("mensagem comum não desliga ninguém e não responde", async () => {
		const r = await naClinica((tx) =>
			processarResposta(tx, {
				telefone: "+5562999990000",
				texto: "Oi, posso remarcar para quinta?",
				canal: "whatsapp_cloud",
			}),
		);

		expect(r).toEqual({ saiu: false, responder: null });
		expect(await naClinica((tx) => lerSaidas(tx))).toHaveLength(0);
	});

	/**
	 * Número desconhecido também recebe a confirmação. Ele pode ser de alguém
	 * cadastrado com outro formato, ou de quem recebeu por engano — nenhum dos
	 * dois deve receber silêncio depois de pedir para parar.
	 */
	it("número que não é de cliente ainda recebe a confirmação", async () => {
		const r = await naClinica((tx) =>
			processarResposta(tx, {
				telefone: "+5511888887777",
				texto: "PARE",
				canal: "whatsapp_cloud",
			}),
		);

		expect(r.saiu).toBe(false);
		expect(r.responder).toMatch(/não vai mais receber/);
	});
});

describe("o webhook acha a clínica", () => {
	/**
	 * Um endpoint só serve todas as clínicas. Sem `external_refs`, achar a
	 * clínica de uma entrega seria uma consulta por clínica a cada webhook — e
	 * um jeito de contar quantas existem cronometrando a resposta.
	 */
	it("o phone_number_id da Meta leva ao schema certo", async () => {
		await naClinica((tx) =>
			conectarCanalOficial(tx, {
				telefone: "+5562988887000",
				providerId: "109876543210987",
				secretRef: "sm://meta",
			}),
		);
		await registrarReferencia("meta", "109876543210987", tenantId);

		expect(await clinicaDaReferencia("meta", "109876543210987")).toBe(tenantId);
		/** Número que não é nosso não acha ninguém, e o webhook descarta com 200. */
		expect(await clinicaDaReferencia("meta", "000000000000000")).toBeNull();
	});
});

describe("entrega, leitura e resposta voltam para a mensagem", () => {
	async function mensagem(): Promise<string> {
		return naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into messages (client_id, channel, body, guardrail_verdict)
				values (${cliente}, 'whatsapp_cloud', 'Oi, Marina.', '{}'::jsonb)
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
	}

	it("o id do provedor amarra o webhook à mensagem", async () => {
		const id = await mensagem();
		await naClinica((tx) => registrarEnvio(tx, id, "wamid.abc"));

		const achou = await naClinica((tx) =>
			registrarEvento(tx, {
				providerId: "wamid.abc",
				tipo: "delivered",
				quando: new Date("2026-08-22T14:00:00Z"),
			}),
		);

		expect(achou).toBe(true);
	});

	/**
	 * A Meta reentrega, e a **primeira** hora é a verdadeira. Sobrescrever faria
	 * "lida às 9h" virar "lida às 14h" numa reentrega da tarde.
	 */
	it("reentrega não move a hora da primeira", async () => {
		const id = await mensagem();
		await naClinica((tx) => registrarEnvio(tx, id, "wamid.def"));

		const primeira = new Date("2026-08-22T09:00:00Z");
		await naClinica((tx) =>
			registrarEvento(tx, { providerId: "wamid.def", tipo: "read", quando: primeira }),
		);
		await naClinica((tx) =>
			registrarEvento(tx, {
				providerId: "wamid.def",
				tipo: "read",
				quando: new Date("2026-08-22T14:00:00Z"),
			}),
		);

		const lida = await naClinica(async (tx) => {
			const { rows } = await sql<{ read_at: Date }>`
				select read_at from messages where id = ${id}
			`.execute(tx);
			return rows[0]?.read_at;
		});
		expect(new Date(lida as Date).toISOString()).toBe(primeira.toISOString());
	});

	/** Webhook de mensagem que não é nossa não acha linha, e o roteador segue. */
	it("id desconhecido não acha nada e não quebra", async () => {
		expect(
			await naClinica((tx) =>
				registrarEvento(tx, {
					providerId: "wamid.de-outra-clinica",
					tipo: "delivered",
					quando: new Date(),
				}),
			),
		).toBe(false);
	});
});

describe("o pareamento por QR", () => {
	const ACEITE = () => ({ userId: usuario, ip: "203.0.113.9" });

	async function umCanalDeQr(telefone = "+5562988887777"): Promise<string> {
		const { id } = await naClinica((tx) => conectarCanalQr(tx, { telefone, aceite: ACEITE() }));
		return id;
	}

	it("o canal nasce sem data de vida: a rampa começa quando conecta", async () => {
		/**
		 * Cadastrar hoje e escanear na semana que vem daria sete dias de vida a um
		 * número que nunca mandou nada — e o primeiro dia dele seria autorizado a
		 * cento e cinquenta mensagens em vez de dez.
		 */
		const id = await umCanalDeQr();
		const { rows } = await naClinica((tx) =>
			sql<{ live_since: Date | null }>`select live_since from channels where id = ${id}`.execute(
				tx,
			),
		);
		expect(rows[0]?.live_since).toBeNull();
	});

	it("conectar carimba a data de vida, e reconectar não a move", async () => {
		const id = await umCanalDeQr();
		await naClinica((tx) => marcarConectado(tx, id));

		/** Trinta dias depois, o número já passou a rampa inteira. */
		await naClinica((tx) =>
			sql`update channels set live_since = current_date - 30 where id = ${id}`.execute(tx),
		);
		await naClinica((tx) => marcarConectado(tx, id));

		const estado = await naClinica((tx) => estadoDoCanal(tx, id));
		expect(estado?.diasDeVida).toBe(30);
	});

	it("conectar apaga o código: segredo usado guardado é segredo vazando", async () => {
		const id = await umCanalDeQr();
		await naClinica((tx) => guardarPareamento(tx, id, "2@abc", daquiASegundos(20)));
		expect((await naClinica((tx) => lerPareamento(tx, id)))?.codigo).toBe("2@abc");

		await naClinica((tx) => marcarConectado(tx, id));

		const p = await naClinica((tx) => lerPareamento(tx, id));
		expect(p?.estado).toBe("connected");
		expect(p?.codigo).toBeNull();
	});

	it("código vencido não é entregue à tela", async () => {
		/**
		 * A validade é conferida pelo relógio do **banco**. Comparar no Node usaria
		 * o relógio de outra máquina, e é assim que a tela mostra um código morto e
		 * a dona fica apontando o celular para nada.
		 */
		const id = await umCanalDeQr();
		await naClinica((tx) => guardarPareamento(tx, id, "2@velho", daquiASegundos(-1)));

		expect((await naClinica((tx) => lerPareamento(tx, id)))?.codigo).toBeNull();
	});

	it("guardar um código volta o canal para conectando e limpa o motivo antigo", async () => {
		const id = await umCanalDeQr();
		await naClinica((tx) => suspenderCanal(tx, id, "caiu três vezes", false));

		await naClinica((tx) => guardarPareamento(tx, id, "2@novo", daquiASegundos(20)));

		const p = await naClinica((tx) => lerPareamento(tx, id));
		expect(p?.estado).toBe("connecting");
		expect(p?.detalhe).toBeNull();
	});
});

describe("quem drena a fila de cada clínica", () => {
	it("o canal conectado diz a espécie, e é ela que decide o processo", async () => {
		/**
		 * Sem a espécie, o remetente tentaria montar um canal de QR — que é um
		 * socket vivo noutro processo — e não mandaria nada, em silêncio.
		 */
		await naClinica((tx) =>
			conectarCanalOficial(tx, { telefone: "+5562977776666", secretRef: "sm://meta/x" }),
		);
		await naClinica((tx) => sql`update channels set status = 'connected'`.execute(tx));

		expect(await naClinica((tx) => canalConectado(tx))).toMatchObject({
			especie: "whatsapp_cloud",
		});
	});

	it("o worker do QR acha o canal dele pelo número, antes de conectar", async () => {
		/**
		 * O processo sobe com o telefone que vai atender, não com o UUID da linha:
		 * um UUID copiado à mão é um erro de cópia esperando acontecer, e o erro
		 * seria escrever o QR de um número no canal de outro.
		 */
		const { id } = await naClinica((tx) =>
			conectarCanalQr(tx, {
				telefone: "+5562966665555",
				aceite: { userId: usuario, ip: "203.0.113.9" },
			}),
		);

		expect(await naClinica((tx) => canalPorNumero(tx, "+5562966665555"))).toEqual({
			id,
			especie: "whatsapp_qr",
			estado: "connecting",
		});
		expect(await naClinica((tx) => canalPorNumero(tx, "+5562900000000"))).toBeNull();
	});
});

function daquiASegundos(s: number): Date {
	return new Date(Date.now() + s * 1000);
}
