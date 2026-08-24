import { podeReceberMensagem, resumoDoToken } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	acharLink,
	gerarLinks,
	placarDoConsentimento,
	registrarDecisao,
} from "./consentimento-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O consentimento de contato contra o Postgres.
 *
 * O que só o banco pode provar: que o token cru **não está lá**, que a decisão
 * e o estado da cliente mudam juntos ou não mudam, que o índice parcial impede
 * dois links abertos para a mesma pessoa, e que o filtro em SQL concorda com
 * `podeReceberMensagem` — que é a régua escrita em TypeScript e lida por outros
 * quatro lugares.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_consent";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;

const AGORA = new Date("2026-08-24T12:00:00Z");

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
		values ('shard-consent', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-consent", { control, shardFor: () => shard })
	).schema;
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	await naClinica(async (tx) => {
		await sql`delete from consent_links`.execute(tx);
		await sql`delete from clients`.execute(tx);
	});
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

interface ClienteNova {
	nome: string;
	telefone?: string | null;
	consentiu?: boolean;
	saiu?: boolean;
	anonimizada?: boolean;
}

async function cliente(c: ClienteNova): Promise<string> {
	return naClinica(async (tx) => {
		const { rows } = await sql<{ id: string }>`
			insert into clients (name, phone_e164, consent_contact, opted_out_at, anonymized_at)
			values (${c.nome}, ${c.telefone === undefined ? `+5511${Math.random().toString().slice(2, 11)}` : c.telefone},
			        ${c.consentiu ?? false}, ${c.saiu ? AGORA : null}, ${c.anonimizada ? AGORA : null})
			returning id
		`.execute(tx);
		return rows[0]?.id as string;
	});
}

describe("quem recebe link", () => {
	it("quem nunca autorizou e tem telefone", async () => {
		await cliente({ nome: "Ana" });
		const links = await naClinica((tx) => gerarLinks(tx, AGORA));

		expect(links).toHaveLength(1);
		expect(links[0]?.nome).toBe("Ana");
		expect(links[0]?.token).toHaveLength(43);
	});

	/**
	 * Os quatro que ficam de fora são exatamente os quatro motivos de bloqueio
	 * de `podeReceberMensagem`, menos "sem consentimento" — que é justamente o
	 * caso que o link resolve.
	 */
	it("quem já autorizou, quem saiu, quem foi anonimizada e quem não tem telefone ficam de fora", async () => {
		await cliente({ nome: "Já autorizou", consentiu: true });
		await cliente({ nome: "Saiu", saiu: true });
		await cliente({ nome: "Anonimizada", anonimizada: true });
		await cliente({ nome: "Sem telefone", telefone: null });

		expect(await naClinica((tx) => gerarLinks(tx, AGORA))).toEqual([]);
	});

	/**
	 * O filtro em SQL e a régua em TypeScript têm que concordar. São duas
	 * escritas da mesma ideia, e a que diverge é sempre a que ninguém está lendo.
	 */
	it("o filtro em SQL concorda com podeReceberMensagem", async () => {
		const casos: Array<{ c: ClienteNova; motivo: string | null }> = [
			{ c: { nome: "Sem consentimento" }, motivo: "sem_consentimento" },
			{ c: { nome: "Saiu", saiu: true }, motivo: "opt_out" },
			{ c: { nome: "Anonimizada", anonimizada: true }, motivo: "anonimizada" },
			{ c: { nome: "Sem telefone", telefone: null }, motivo: "sem_consentimento" },
			{ c: { nome: "Pode", consentiu: true }, motivo: null },
		];

		for (const caso of casos) await cliente(caso.c);
		const links = await naClinica((tx) => gerarLinks(tx, AGORA));
		const receberam = new Set(links.map((l) => l.nome));

		for (const caso of casos) {
			const veredicto = podeReceberMensagem({
				consentContact: caso.c.consentiu ?? false,
				optedOutAt: caso.c.saiu ? AGORA : null,
				anonymizedAt: caso.c.anonimizada ? AGORA : null,
				phoneE164: caso.c.telefone === null ? null : "+5511999999999",
			});

			/**
			 * Recebe link **exatamente** quem a régua bloqueia por falta de
			 * consentimento e tem para onde mandar. O "sem telefone" acima é o
			 * caso que separa as duas coisas: a régua diz `sem_consentimento`
			 * porque essa checagem vem antes, e o SQL não gera link porque não há
			 * canal.
			 */
			const deveria = veredicto.motivo === "sem_consentimento" && caso.c.telefone !== null;
			expect(receberam.has(caso.c.nome), `${caso.c.nome}`).toBe(deveria);
		}
	});

	/** Reemitir daria duas provas possíveis para a mesma pergunta. */
	it("não emite um segundo link para quem já tem um aberto", async () => {
		await cliente({ nome: "Ana" });

		expect(await naClinica((tx) => gerarLinks(tx, AGORA))).toHaveLength(1);
		expect(await naClinica((tx) => gerarLinks(tx, AGORA))).toEqual([]);
	});

	/** O índice parcial é a tranca do banco, não a do código. */
	it("o banco recusa dois links abertos para a mesma cliente", async () => {
		const ana = await cliente({ nome: "Ana" });
		await naClinica((tx) => gerarLinks(tx, AGORA));

		await expect(
			naClinica((tx) =>
				sql`
					insert into consent_links (client_id, token_hash, expires_at)
					values (${ana}::uuid, ${resumoDoToken("outro")}, ${AGORA})
				`.execute(tx),
			),
		).rejects.toThrow(/consent_links_um_aberto/);
	});

	/**
	 * Quem respondeu "sim" e depois foi excluída do consentimento por outro
	 * caminho — o cadastro, uma correção — volta para a fila. É a diferença entre
	 * "já perguntamos" e "ela decidiu".
	 */
	it("depois de decidido, um link novo pode ser emitido", async () => {
		const ana = await cliente({ nome: "Ana" });
		const [primeiro] = await naClinica((tx) => gerarLinks(tx, AGORA));

		await naClinica(async (tx) => {
			const l = await acharLink(tx, primeiro?.token as string);
			await registrarDecisao(tx, l?.id as string, "granted", AGORA);
			await sql`update clients set consent_contact = false where id = ${ana}::uuid`.execute(tx);
		});

		expect(await naClinica((tx) => gerarLinks(tx, AGORA))).toHaveLength(1);
	});

	/**
	 * **Opt-out ganha do "sim".** Um gatilho do banco recusa voltar
	 * `opted_out_at` a nulo, e `podeReceberMensagem` põe opt-out acima de tudo.
	 * A resposta fica registrada — ela aconteceu — e o efeito não.
	 */
	it("quem já saiu clicando em sim continua fora, e a página sabe disso", async () => {
		const ana = await cliente({ nome: "Ana" });
		const [link] = await naClinica((tx) => gerarLinks(tx, AGORA));
		await naClinica((tx) =>
			sql`update clients set opted_out_at = ${AGORA} where id = ${ana}::uuid`.execute(tx),
		);

		const depois = await naClinica(async (tx) => {
			const l = await acharLink(tx, link?.token as string);
			await registrarDecisao(tx, l?.id as string, "granted", AGORA);
			return acharLink(tx, link?.token as string);
		});

		expect(depois?.decisao).toBe("granted");
		expect(depois?.saiu).toBe(true);

		const c = await naClinica(async (tx) => {
			const { rows } = await sql<{ opted_out_at: Date | null }>`
				select opted_out_at from clients where id = ${ana}::uuid
			`.execute(tx);
			return rows[0];
		});
		expect(c?.opted_out_at).not.toBeNull();
	});
});

describe("o token não fica guardado", () => {
	/**
	 * O pior defeito possível deste módulo, e o mais silencioso: tudo funciona
	 * igual com o token em claro na tabela.
	 */
	it("nenhuma coluna da tabela contém o token", async () => {
		await cliente({ nome: "Ana" });
		const [link] = await naClinica((tx) => gerarLinks(tx, AGORA));
		const token = link?.token as string;

		const { rows } = await naClinica((tx) =>
			sql<{ tudo: string }>`select consent_links::text as tudo from consent_links`.execute(tx),
		);

		expect(rows[0]?.tudo).not.toContain(token);
		expect(rows[0]?.tudo).toContain(resumoDoToken(token).toString("hex"));
	});

	it("o token acha a linha; qualquer outro não acha nada", async () => {
		await cliente({ nome: "Ana" });
		const [link] = await naClinica((tx) => gerarLinks(tx, AGORA));

		expect(await naClinica((tx) => acharLink(tx, link?.token as string))).not.toBeNull();
		expect(await naClinica((tx) => acharLink(tx, "chute"))).toBeNull();
	});
});

describe("a decisão", () => {
	async function comLink(): Promise<{ clienteId: string; token: string }> {
		const clienteId = await cliente({ nome: "Ana" });
		const [link] = await naClinica((tx) => gerarLinks(tx, AGORA));
		return { clienteId, token: link?.token as string };
	}

	async function estadoDaCliente(id: string) {
		return naClinica(async (tx) => {
			const { rows } = await sql<{
				consent_contact: boolean;
				consent_at: Date | null;
				opted_out_at: Date | null;
			}>`
				select consent_contact, consent_at, opted_out_at from clients where id = ${id}::uuid
			`.execute(tx);
			return rows[0];
		});
	}

	/**
	 * A prova e o estado que o guarda-corpo lê **não podem** divergir. Um
	 * `consent_contact` verdadeiro sem link que o explique é exatamente o que a
	 * auditoria vem procurar.
	 */
	it("sim marca a cliente e carimba a data", async () => {
		const { clienteId, token } = await comLink();

		await naClinica(async (tx) => {
			const l = await acharLink(tx, token);
			expect(await registrarDecisao(tx, l?.id as string, "granted", AGORA)).toBe(true);
		});

		const c = await estadoDaCliente(clienteId);
		expect(c?.consent_contact).toBe(true);
		expect(c?.consent_at).not.toBeNull();
		expect(c?.opted_out_at).toBeNull();
	});

	/**
	 * Recusa vira opt-out, e não só ausência de consentimento. Sem consentimento
	 * é "ainda não perguntamos" e permite perguntar de novo; opt-out é "ela disse
	 * não". Tratar as duas igual manda um segundo link para quem acabou de
	 * recusar.
	 */
	it("não vira opt-out, não apenas falta de consentimento", async () => {
		const { clienteId, token } = await comLink();

		await naClinica(async (tx) => {
			const l = await acharLink(tx, token);
			await registrarDecisao(tx, l?.id as string, "refused", AGORA);
		});

		const c = await estadoDaCliente(clienteId);
		expect(c?.consent_contact).toBe(false);
		expect(c?.opted_out_at).not.toBeNull();
	});

	/** Recarregar a página não pode reescrever a resposta que já vale. */
	it("o segundo clique não muda nada", async () => {
		const { clienteId, token } = await comLink();

		await naClinica(async (tx) => {
			const l = await acharLink(tx, token);
			await registrarDecisao(tx, l?.id as string, "granted", AGORA);
			expect(await registrarDecisao(tx, l?.id as string, "refused", AGORA)).toBe(false);
		});

		const c = await estadoDaCliente(clienteId);
		expect(c?.consent_contact).toBe(true);
		expect(c?.opted_out_at).toBeNull();
	});

	it("a decisão fica legível no link, para a página confirmar qual foi", async () => {
		const { token } = await comLink();

		const depois = await naClinica(async (tx) => {
			const l = await acharLink(tx, token);
			await registrarDecisao(tx, l?.id as string, "refused", AGORA);
			return acharLink(tx, token);
		});

		expect(depois?.decisao).toBe("refused");
		expect(depois?.decididoEm).not.toBeNull();
	});

	it("o banco recusa data sem decisão", async () => {
		const ana = await cliente({ nome: "Ana" });

		await expect(
			naClinica((tx) =>
				sql`
					insert into consent_links (client_id, token_hash, expires_at, decided_at)
					values (${ana}::uuid, ${resumoDoToken("x")}, ${AGORA}, ${AGORA})
				`.execute(tx),
			),
		).rejects.toThrow(/consent_links_decisao_completa/);
	});
});

describe("o placar", () => {
	/**
	 * A mesma pessoa não pode aparecer em duas colunas: a soma passaria do total
	 * de clientes, e é o tipo de tela que faz a dona parar de acreditar no resto.
	 */
	it("cada cliente conta em exatamente um lugar", async () => {
		await cliente({ nome: "Autorizou", consentiu: true });
		await cliente({ nome: "Saiu", saiu: true });
		await cliente({ nome: "Sem telefone", telefone: null });
		await cliente({ nome: "Vai receber link" });
		await cliente({ nome: "Ainda não perguntamos" });

		await naClinica((tx) => gerarLinks(tx, AGORA, 1));

		const p = await naClinica((tx) => placarDoConsentimento(tx));
		const soma = p.autorizados + p.semConsentimento + p.recusaram + p.aguardando + p.semTelefone;

		expect(soma).toBe(5);
		expect(p.autorizados).toBe(1);
		expect(p.recusaram).toBe(1);
		expect(p.semTelefone).toBe(1);
		expect(p.aguardando).toBe(1);
		expect(p.semConsentimento).toBe(1);
	});

	/** Anonimizada não conta em lugar nenhum: não há para quem perguntar. */
	it("anonimizada fica fora do placar inteiro", async () => {
		await cliente({ nome: "Anonimizada", anonimizada: true });

		const p = await naClinica((tx) => placarDoConsentimento(tx));
		expect(p.autorizados + p.semConsentimento + p.recusaram + p.aguardando + p.semTelefone).toBe(0);
	});
});
