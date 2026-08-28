import { MAX_CHARS_DA_REGRA, MAX_REGRAS_DO_AGENTE, RegraInvalidaError } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	agenteDoCanal,
	apagarRegra,
	criarAgenteDeConversa,
	criarRegra,
	escolherQuemAtende,
	garantirPrimeiroAgente,
	lerFrota,
	lerRegras,
	ligarAgente,
	ligarRegra,
	salvarAgenteDeConversa,
} from "./agente-repo";
import { lerAgentes } from "./base-repo";
import {
	abrirConversa,
	apagarConversasDaCliente,
	conversasSemVetor,
	encerrarConversa,
	exemplosFixos,
	exemplosSemVetor,
	gravarExemplos,
	gravarTurno,
	gravarVetorDoExemplo,
	gravarVetorDoResumo,
	lerConversa,
	lerExemplos,
	lerMensagens,
	recuperarDaCliente,
	recuperarExemplos,
	salvarResumo,
	trocarExemplo,
	ultimoEnsaio,
} from "./conversa-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * A frota de agentes de conversa e as coisas que só o banco garante: que no
 * máximo um atende o canal, que nenhum deles vaza para a tela do piloto
 * automático, e que o material de estilo de um não chega ao outro.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_conversa";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;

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
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-cv', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-cv", { control, shardFor: () => shard })
	).schema;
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
		await sql`delete from agent_tool_calls`.execute(tx);
		await sql`delete from agent_runs`.execute(tx);
		await sql`delete from agents`.execute(tx);
		await sql`delete from conversations`.execute(tx);
		await sql`delete from style_examples`.execute(tx);
		await sql`delete from clients`.execute(tx);
	});
});

/** Um agente da frota. Quase todo teste daqui para baixo precisa de um id. */
async function umAgente(nome = "Atendimento"): Promise<string> {
	const frota = await naClinica((tx) => lerFrota(tx));
	if (frota.length === 0) return (await naClinica((tx) => garantirPrimeiroAgente(tx))).id;
	return naClinica((tx) => criarAgenteDeConversa(tx, { nome, prompt: "" }));
}

/** Uma ficha mínima. O que importa dela aqui é o id e o `on delete cascade`. */
async function criarCliente(nome: string): Promise<string> {
	const { rows } = await naClinica((tx) =>
		sql<{ id: string }>`insert into clients (name) values (${nome}) returning id`.execute(tx),
	);
	return rows[0]?.id as string;
}

describe("a frota de agentes", () => {
	/** Migração cria estrutura; a primeira linha é do primeiro uso. */
	it("não nasce com o schema", async () => {
		expect(await naClinica((tx) => lerFrota(tx))).toEqual([]);
	});

	it("o primeiro nasce ligado, atendendo o canal e sem capacidade nenhuma", async () => {
		const a = await naClinica((tx) => garantirPrimeiroAgente(tx));
		expect(a.prompt.length).toBeGreaterThan(0);
		expect(a.ligado).toBe(true);
		expect(a.atendeCanal).toBe(true);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`
				select count(*) as n from agent_capabilities where agent_id = ${a.id}
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	/** O primeiro é semente, não fábrica: chamar de novo devolve o mesmo. */
	it("só semeia enquanto a frota está vazia", async () => {
		const primeiro = await naClinica((tx) => garantirPrimeiroAgente(tx));
		const segundo = await naClinica((tx) => garantirPrimeiroAgente(tx));
		expect(segundo.id).toBe(primeiro.id);
		expect(await naClinica((tx) => lerFrota(tx))).toHaveLength(1);
	});

	/**
	 * Agente novo nasce **desligado e fora do canal**. Ele ainda não tem acervo,
	 * exemplo nem regra — ligá-lo sozinho seria a plataforma pondo no ar uma voz
	 * que ninguém ensaiou.
	 */
	it("o segundo nasce desligado e fora do canal", async () => {
		await naClinica((tx) => garantirPrimeiroAgente(tx));
		const id = await naClinica((tx) =>
			criarAgenteDeConversa(tx, { nome: "Pós-venda", prompt: "Fale curto." }),
		);

		const frota = await naClinica((tx) => lerFrota(tx));
		expect(frota).toHaveLength(2);
		expect(frota.find((a) => a.id === id)).toMatchObject({ ligado: false, atendeCanal: false });
	});

	/**
	 * Duas vozes no mesmo número é o defeito que ninguém percebe até uma cliente
	 * receber duas respostas. O índice parcial é quem impede — não este arquivo.
	 */
	it("recusa um segundo no canal, escrito direto no banco", async () => {
		await naClinica((tx) => garantirPrimeiroAgente(tx));
		await expect(
			naClinica((tx) =>
				sql`
					insert into agents (provenance, name, role, serves_channel)
					values ('tenant'::agent_provenance, 'Outro', 'atendimento', true)
				`.execute(tx),
			),
		).rejects.toThrow(/agents_um_no_canal/);
	});

	/** Trocar quem atende apaga o anterior na mesma transação. */
	it("troca quem atende, e sobra um só", async () => {
		const primeiro = await naClinica((tx) => garantirPrimeiroAgente(tx));
		const outro = await naClinica((tx) =>
			criarAgenteDeConversa(tx, { nome: "Pós-venda", prompt: "" }),
		);

		expect(await naClinica((tx) => escolherQuemAtende(tx, outro))).toBe(true);

		const frota = await naClinica((tx) => lerFrota(tx));
		expect(frota.filter((a) => a.atendeCanal).map((a) => a.id)).toEqual([outro]);
		expect(frota.find((a) => a.id === primeiro.id)?.atendeCanal).toBe(false);
		expect(await naClinica((tx) => agenteDoCanal(tx))).toMatchObject({ id: outro });
	});

	it("recusa papel fora do catálogo", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into agents (provenance, name, role)
					values ('tenant'::agent_provenance, 'X', 'vendedor')
				`.execute(tx),
			),
		).rejects.toThrow(/agents_role_conhecido/);
	});

	it("não aparece na tela do piloto automático", async () => {
		await naClinica((tx) => garantirPrimeiroAgente(tx));
		await naClinica((tx) => criarAgenteDeConversa(tx, { nome: "Pós-venda", prompt: "" }));
		expect(await naClinica((tx) => lerAgentes(tx))).toEqual([]);
	});

	it("guarda o nome e a doutrinação", async () => {
		const a = await naClinica((tx) => garantirPrimeiroAgente(tx));
		await naClinica((tx) =>
			salvarAgenteDeConversa(tx, { id: a.id, nome: "Recepção", prompt: "Fale curto." }),
		);

		expect(await naClinica((tx) => agenteDoCanal(tx))).toMatchObject({
			nome: "Recepção",
			prompt: "Fale curto.",
		});
	});

	/**
	 * O texto e o interruptor moram em telas diferentes: a dona corrige o jeito
	 * de falar em Configuração e liga o agente no interruptor. Enquanto os dois
	 * campos iam no mesmo `update`, corrigir uma vírgula desligava o agente.
	 */
	it("salvar o texto não mexe no interruptor, e ligar não mexe no texto", async () => {
		const a = await naClinica((tx) => garantirPrimeiroAgente(tx));
		await naClinica((tx) => ligarAgente(tx, { id: a.id, ligado: false }));
		await naClinica((tx) =>
			salvarAgenteDeConversa(tx, { id: a.id, nome: a.nome, prompt: "Fale curto." }),
		);

		expect(await naClinica((tx) => agenteDoCanal(tx))).toMatchObject({
			prompt: "Fale curto.",
			ligado: false,
		});

		await naClinica((tx) => ligarAgente(tx, { id: a.id, ligado: true }));
		expect(await naClinica((tx) => agenteDoCanal(tx))).toMatchObject({
			prompt: "Fale curto.",
			ligado: true,
		});
	});

	/**
	 * O `where role` não é redundante com o id: é o que impede esta tela de
	 * escrever no gestor se um id vier trocado de uma aba aberta há muito tempo.
	 */
	it("não escreve num agente que não é de conversa", async () => {
		const { rows } = await naClinica((tx) =>
			sql<{ id: string }>`
				insert into agents (provenance, builtin_key, name)
				values ('builtin'::agent_provenance, 'engine.nightly', 'Gestor')
				returning id
			`.execute(tx),
		);
		const gestor = rows[0]?.id as string;

		const escreveu = await naClinica((tx) =>
			salvarAgenteDeConversa(tx, { id: gestor, nome: "Gestor", prompt: "invadido" }),
		);
		expect(escreveu).toBe(false);
		expect(await naClinica((tx) => escolherQuemAtende(tx, gestor))).toBe(false);
	});
});

describe("as regras do agente", () => {
	it("nasce sem nenhuma, e guarda na ordem em que foram escritas", async () => {
		const a = await umAgente();
		expect(await naClinica((tx) => lerRegras(tx, a))).toEqual([]);

		await naClinica((tx) => criarRegra(tx, { agentId: a, tipo: "do", texto: "Seja breve." }));
		await naClinica((tx) =>
			criarRegra(tx, { agentId: a, tipo: "dont", texto: "Não mande áudio." }),
		);

		expect(await naClinica((tx) => lerRegras(tx, a))).toMatchObject([
			{ tipo: "do", texto: "Seja breve.", ligada: true },
			{ tipo: "dont", texto: "Não mande áudio.", ligada: true },
		]);
	});

	/**
	 * Desligar não apaga: a regra desligada é o outro lado do experimento, e ela
	 * fica guardada justamente para ser religada e comparada.
	 */
	it("desligada some do prompt e continua na tela", async () => {
		const a = await umAgente();
		const id = await naClinica((tx) =>
			criarRegra(tx, { agentId: a, tipo: "do", texto: "Seja breve." }),
		);

		await naClinica((tx) => ligarRegra(tx, { agentId: a, id, ligada: false }));

		expect(await naClinica((tx) => lerRegras(tx, a, { somenteLigadas: true }))).toEqual([]);
		expect(await naClinica((tx) => lerRegras(tx, a))).toHaveLength(1);
	});

	it("a regra de um agente não aparece no outro", async () => {
		const meu = await umAgente();
		const outro = await umAgente("Pós-venda");
		await naClinica((tx) => criarRegra(tx, { agentId: meu, tipo: "do", texto: "Seja breve." }));

		expect(await naClinica((tx) => lerRegras(tx, outro))).toEqual([]);
	});

	/** O `agent_id` no `where` fecha a porta do id vindo de uma aba antiga. */
	it("não liga nem apaga regra de outro agente", async () => {
		const meu = await umAgente();
		const outro = await umAgente("Pós-venda");
		const id = await naClinica((tx) =>
			criarRegra(tx, { agentId: meu, tipo: "do", texto: "Seja breve." }),
		);

		expect(await naClinica((tx) => ligarRegra(tx, { agentId: outro, id, ligada: false }))).toBe(
			false,
		);
		expect(await naClinica((tx) => apagarRegra(tx, { agentId: outro, id }))).toBe(false);
		expect(await naClinica((tx) => lerRegras(tx, meu))).toHaveLength(1);
	});

	it("recusa regra vazia, longa demais e acima do teto", async () => {
		const a = await umAgente();

		await expect(
			naClinica((tx) => criarRegra(tx, { agentId: a, tipo: "do", texto: "   " })),
		).rejects.toThrow(RegraInvalidaError);

		await expect(
			naClinica((tx) =>
				criarRegra(tx, { agentId: a, tipo: "do", texto: "x".repeat(MAX_CHARS_DA_REGRA + 1) }),
			),
		).rejects.toThrow(RegraInvalidaError);

		for (let i = 0; i < MAX_REGRAS_DO_AGENTE; i++) {
			await naClinica((tx) => criarRegra(tx, { agentId: a, tipo: "do", texto: `regra ${i}` }));
		}
		await expect(
			naClinica((tx) => criarRegra(tx, { agentId: a, tipo: "do", texto: "a mais uma" })),
		).rejects.toThrow(RegraInvalidaError);
	});

	/** A tabela também recusa, para o dia em que um caminho novo pule o core. */
	it("o banco recusa espécie fora do par e corpo vazio", async () => {
		const a = await umAgente();

		await expect(
			naClinica((tx) =>
				sql`insert into agent_rules (agent_id, kind, body) values (${a}, 'talvez', 'x')`.execute(
					tx,
				),
			),
		).rejects.toThrow(/agent_rules_especie_conhecida/);

		await expect(
			naClinica((tx) =>
				sql`insert into agent_rules (agent_id, kind, body) values (${a}, 'do', '   ')`.execute(tx),
			),
		).rejects.toThrow(/agent_rules_corpo_nao_vazio/);
	});

	it("some junto com o agente", async () => {
		const a = await umAgente();
		await naClinica((tx) => criarRegra(tx, { agentId: a, tipo: "do", texto: "Seja breve." }));

		await naClinica((tx) => sql`delete from agents where id = ${a}`.execute(tx));

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from agent_rules`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});
});

describe("a conversa guardada", () => {
	const abrirEnsaio = async (agentId?: string) =>
		naClinica((tx) =>
			abrirConversa(tx, {
				canal: "ensaio",
				origem: "ensaio",
				agentId: agentId ?? null,
			}),
		);

	it("começa vazia, no ordinal 1", async () => {
		const c = await abrirEnsaio();
		expect(c).toMatchObject({ resumo: "", resumoAte: 0, proximoOrdinal: 1 });
	});

	it("conta o próximo ordinal a partir do que já foi gravado", async () => {
		const c = await abrirEnsaio();
		await naClinica((tx) =>
			gravarTurno(tx, { conversaId: c.id, ordinal: 1, quem: "cliente", texto: "oi" }),
		);
		await naClinica((tx) =>
			gravarTurno(tx, { conversaId: c.id, ordinal: 2, quem: "agente", texto: "Oi!" }),
		);

		expect((await naClinica((tx) => lerConversa(tx, c.id)))?.proximoOrdinal).toBe(3);
	});

	/**
	 * Duas mensagens com o mesmo ordinal embaralhariam a conversa em silêncio —
	 * a janela leria a resposta antes da pergunta e ninguém ligaria uma coisa à
	 * outra. O `unique` faz isso estourar.
	 */
	it("recusa dois turnos no mesmo ordinal", async () => {
		const c = await abrirEnsaio();
		await naClinica((tx) =>
			gravarTurno(tx, { conversaId: c.id, ordinal: 1, quem: "cliente", texto: "oi" }),
		);

		await expect(
			naClinica((tx) =>
				gravarTurno(tx, { conversaId: c.id, ordinal: 1, quem: "agente", texto: "Oi!" }),
			),
		).rejects.toThrow(/cm_conversa_ordinal/);
	});

	it("devolve as mensagens em ordem, independente de como entraram", async () => {
		const c = await abrirEnsaio();
		for (const o of [3, 1, 2]) {
			await naClinica((tx) =>
				gravarTurno(tx, { conversaId: c.id, ordinal: o, quem: "cliente", texto: `t${o}` }),
			);
		}

		const m = await naClinica((tx) => lerMensagens(tx, c.id));
		expect(m.map((x) => x.texto)).toEqual(["t1", "t2", "t3"]);
	});

	it("guarda o resumo junto com o alcance dele", async () => {
		const c = await abrirEnsaio();
		await naClinica((tx) =>
			salvarResumo(tx, { conversaId: c.id, texto: "Ela quer marcar sábado.", ate: 6 }),
		);

		expect(await naClinica((tx) => lerConversa(tx, c.id))).toMatchObject({
			resumo: "Ela quer marcar sábado.",
			resumoAte: 6,
		});
	});

	/**
	 * Ensaiar **com** uma cliente é o único jeito de ensaiar a memória longa: para
	 * ver se o agente lembra da cliente de março, é preciso conversar como ela.
	 *
	 * O que protege não é uma proibição, e sim o encerramento: enquanto a
	 * conversa está aberta, ela existe só para si mesma. Veja `0033`.
	 */
	it("aceita ensaio amarrado a uma cliente, e ele não vira memória sozinho", async () => {
		const cliente = await criarCliente("Ana Souza");
		const c = await naClinica((tx) =>
			abrirConversa(tx, { canal: "ensaio", origem: "ensaio", clientId: cliente }),
		);
		await naClinica((tx) =>
			salvarResumo(tx, { conversaId: c.id, texto: "Ensaio em andamento.", ate: 1 }),
		);

		/** Aberta: o worker não a alcança, então ela não entra na memória. */
		expect(await naClinica((tx) => conversasSemVetor(tx))).toEqual([]);
	});

	it("recusa canal fora do catálogo", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into conversations (channel, origin) values ('telegram', 'real')
				`.execute(tx),
			),
		).rejects.toThrow(/conversations_canal_conhecido/);
	});

	/**
	 * Conversa não é prontuário: não está sob a guarda de 20 anos do CFM. Nos
	 * dois caminhos da LGPD ela vai embora — aqui, o de apagar a ficha inteira.
	 */
	it("some quando a cliente é apagada", async () => {
		const cliente = await criarCliente("Bia Nunes");
		const c = await naClinica((tx) =>
			abrirConversa(tx, { canal: "whatsapp_qr", origem: "real", clientId: cliente }),
		);
		await naClinica((tx) =>
			gravarTurno(tx, { conversaId: c.id, ordinal: 1, quem: "cliente", texto: "oi" }),
		);

		await naClinica((tx) => sql`delete from clients where id = ${cliente}`.execute(tx));

		expect(await naClinica((tx) => lerConversa(tx, c.id))).toBeNull();
		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from conversation_messages`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	/** E aqui, o caminho da anonimização, em que a ficha continua existindo. */
	it("some quando a cliente é anonimizada", async () => {
		const cliente = await criarCliente("Carla Dias");
		const c = await naClinica((tx) =>
			abrirConversa(tx, { canal: "whatsapp_qr", origem: "real", clientId: cliente }),
		);

		const apagadas = await naClinica((tx) => apagarConversasDaCliente(tx, cliente));
		expect(apagadas).toBe(1);
		expect(await naClinica((tx) => lerConversa(tx, c.id))).toBeNull();
	});

	/**
	 * Só ensaio, e só **deste** agente. Com uma frota, a conversa mais recente da
	 * clínica costuma ser a do agente vizinho — e a dona continuaria um ensaio
	 * que não é o dela, sem nada na tela indicando a troca.
	 */
	it("acha o último ensaio, e só o do agente pedido", async () => {
		const cliente = await criarCliente("Dora Melo");
		const meu = await umAgente();
		const outro = await umAgente("Pós-venda");

		await naClinica((tx) =>
			abrirConversa(tx, { canal: "whatsapp_qr", origem: "real", clientId: cliente }),
		);
		const ensaio = await abrirEnsaio(meu);
		await abrirEnsaio(outro);

		expect(await naClinica((tx) => ultimoEnsaio(tx, meu))).toBe(ensaio.id);
	});
});

describe("o jeito de falar", () => {
	const par = (pergunta: string, classe = "seguro", agentId: string | null = null) => ({
		agentId,
		pergunta,
		resposta: "Abrimos de terça a sábado, das 9h às 19h.",
		classe,
		origem: "import" as const,
	});

	it("guarda os pares e devolve para a tela", async () => {
		const a = await umAgente();
		await naClinica((tx) => gravarExemplos(tx, [par("abrem sábado?"), par("onde fica?")]));

		const lista = await naClinica((tx) => lerExemplos(tx, a));
		expect(lista).toHaveLength(2);
		expect(lista[0]).toMatchObject({ aprovado: true, fixado: false, indexado: false });
	});

	/**
	 * Regra 9, no banco. Um par sobre assunto sensível é descartado na leitura do
	 * arquivo; o `check` é a tranca para o dia em que um caminho novo esquecer a
	 * primeira.
	 */
	it("recusa exemplo de assunto sensível", async () => {
		await expect(
			naClinica((tx) => gravarExemplos(tx, [par("e pra gordura?", "sensivel")])),
		).rejects.toThrow(/se_classe_conhecida/);
	});

	/**
	 * Duas camadas, como no acervo: o exemplo da clínica chega a todo agente; o
	 * de um agente não chega ao vizinho.
	 *
	 * É onde o erro seria invisível — um exemplo que vaza não falha nem aparece,
	 * ele só ensina o tom de outro agente.
	 */
	it("o exemplo de um agente não chega ao outro, e o da clínica chega aos dois", async () => {
		const meu = await umAgente();
		const outro = await umAgente("Pós-venda");

		await naClinica((tx) =>
			gravarExemplos(tx, [
				par("da clínica"),
				par("só meu", "seguro", meu),
				par("só do outro", "seguro", outro),
			]),
		);

		const meus = await naClinica((tx) => lerExemplos(tx, meu));
		expect(meus.map((e) => e.pergunta).sort()).toEqual(["da clínica", "só meu"]);

		const dele = await naClinica((tx) => lerExemplos(tx, outro));
		expect(dele.map((e) => e.pergunta).sort()).toEqual(["da clínica", "só do outro"]);
	});

	it("só entra no prompt fixo o que está aprovado e fixado", async () => {
		const a = await umAgente();
		await naClinica((tx) => gravarExemplos(tx, [par("a"), par("b"), par("c")]));
		const [primeiro, segundo] = await naClinica((tx) => lerExemplos(tx, a));

		await naClinica((tx) => trocarExemplo(tx, primeiro?.id as string, { fixado: true }));
		await naClinica((tx) =>
			trocarExemplo(tx, segundo?.id as string, { fixado: true, aprovado: false }),
		);

		const fixos = await naClinica((tx) => exemplosFixos(tx, a));
		expect(fixos.map((f) => f.id)).toEqual([primeiro?.id]);
	});

	/** Fixado já está no prompt estável; repeti-lo aqui seria pagar duas vezes. */
	it("a busca por semelhança pula os fixados", async () => {
		const a = await umAgente();
		await naClinica((tx) => gravarExemplos(tx, [par("a"), par("b")]));
		const [primeiro] = await naClinica((tx) => lerExemplos(tx, a));

		await naClinica(async (tx) => {
			for (const e of await lerExemplos(tx, a)) await gravarVetorDoExemplo(tx, e.id, vetor(0.5));
			await trocarExemplo(tx, primeiro?.id as string, { fixado: true });
		});

		const achados = await naClinica((tx) => recuperarExemplos(tx, a, vetor(0.5)));
		expect(achados).toHaveLength(1);
	});

	/** A camada também vale na recuperação por semelhança, não só na lista. */
	it("a busca por semelhança respeita a camada do agente", async () => {
		const meu = await umAgente();
		const outro = await umAgente("Pós-venda");
		await naClinica((tx) =>
			gravarExemplos(tx, [par("da clínica"), par("só do outro", "seguro", outro)]),
		);

		await naClinica(async (tx) => {
			for (const e of await lerExemplos(tx, outro))
				await gravarVetorDoExemplo(tx, e.id, vetor(0.5));
		});

		const meus = await naClinica((tx) => recuperarExemplos(tx, meu, vetor(0.5)));
		expect(meus.map((e) => e.pergunta)).toEqual(["da clínica"]);
	});

	it("o worker só pega o que ainda não tem vetor", async () => {
		await naClinica((tx) => gravarExemplos(tx, [par("a"), par("b")]));
		const pendentes = await naClinica((tx) => exemplosSemVetor(tx));
		expect(pendentes).toHaveLength(2);

		await naClinica((tx) => gravarVetorDoExemplo(tx, pendentes[0]?.id as string, vetor(0.1)));
		expect(await naClinica((tx) => exemplosSemVetor(tx))).toHaveLength(1);
	});
});

describe("a memória longa", () => {
	const encerrada = async (
		clientId: string | null,
		resumo: string,
		origem: "real" | "ensaio" = "real",
	) => {
		const c = await naClinica((tx) =>
			abrirConversa(tx, {
				canal: origem === "ensaio" ? "ensaio" : "whatsapp_qr",
				origem,
				clientId,
			}),
		);
		await naClinica(async (tx) => {
			await salvarResumo(tx, { conversaId: c.id, texto: resumo, ate: 1 });
			await encerrarConversa(tx, c.id);
		});
		return c.id;
	};

	it("só vetoriza conversa encerrada, com cliente e com resumo", async () => {
		const ana = await criarCliente("Ana Souza");
		await encerrada(ana, "Ela quer limpeza de pele no sábado.");
		await encerrada(null, "Número desconhecido perguntando horário.");
		await encerrada(ana, "");

		/** Aberta, com tudo o mais no lugar. */
		const aberta = await naClinica((tx) =>
			abrirConversa(tx, { canal: "whatsapp_qr", origem: "real", clientId: ana }),
		);
		await naClinica((tx) =>
			salvarResumo(tx, { conversaId: aberta.id, texto: "Conversando agora.", ate: 1 }),
		);

		const fila = await naClinica((tx) => conversasSemVetor(tx));
		expect(fila).toHaveLength(1);
		expect(fila[0]?.resumo).toContain("limpeza de pele");
	});

	/**
	 * **Ensaio encerrado não é memória de ninguém.**
	 *
	 * O ensaio pode ser amarrado a uma cliente de verdade — é a única forma de
	 * testar se o agente lembra dela. A proteção era só o encerramento, e
	 * encerrar é um botão na própria tela de ensaio: a dona fingia ser a Ana,
	 * clicava em encerrar, e o que ela mesma digitou virava memória longa da Ana.
	 * Com uma frota de agentes o ensaio deixa de ser eventual.
	 */
	it("ensaio encerrado nunca entra na fila de vetorização", async () => {
		const ana = await criarCliente("Ana Souza");
		await encerrada(ana, "A dona fingindo ser a Ana, testando o agente.", "ensaio");

		expect(await naClinica((tx) => conversasSemVetor(tx))).toEqual([]);
	});

	/**
	 * O pior defeito possível neste produto seria contar a uma pessoa o que outra
	 * falou. O `where client_id` é a defesa, e é isto que a prova.
	 */
	it("nunca devolve conversa de outra cliente", async () => {
		const ana = await criarCliente("Ana Souza");
		const bia = await criarCliente("Bia Nunes");

		const daAna = await encerrada(ana, "Ana quer limpeza de pele no sábado.");
		const daBia = await encerrada(bia, "Bia quer limpeza de pele no sábado.");

		await naClinica(async (tx) => {
			await gravarVetorDoResumo(tx, daAna, vetor(0.5));
			await gravarVetorDoResumo(tx, daBia, vetor(0.5));
		});

		const paraAna = await naClinica((tx) => recuperarDaCliente(tx, ana, vetor(0.5)));
		expect(paraAna.map((l) => l.conversaId)).toEqual([daAna]);
	});

	/** A conversa em curso já está na janela, com o texto original. */
	it("exclui a conversa de agora", async () => {
		const ana = await criarCliente("Ana Souza");
		const antiga = await encerrada(ana, "Falamos de limpeza de pele.");
		const outra = await encerrada(ana, "Falamos de horário no sábado.");

		await naClinica(async (tx) => {
			await gravarVetorDoResumo(tx, antiga, vetor(0.5));
			await gravarVetorDoResumo(tx, outra, vetor(0.5));
		});

		const achadas = await naClinica((tx) =>
			recuperarDaCliente(tx, ana, vetor(0.5), { excluir: outra }),
		);
		expect(achadas.map((l) => l.conversaId)).toEqual([antiga]);
	});

	/**
	 * `order by ... limit 3` ordena, ele não julga: sem piso, a busca sempre
	 * devolvia três conversas, por menos parecidas que fossem. Uma cliente
	 * escrevendo "oi, tudo bem?" recebia as três mais recentes dela, e o agente
	 * abria o papo recitando o que ela tinha pedido meses antes.
	 */
	it("não devolve conversa que não tem a ver com a pergunta", async () => {
		const ana = await criarCliente("Ana Souza");
		const antiga = await encerrada(ana, "Ana quer limpeza de pele no sábado.");
		await naClinica((tx) => gravarVetorDoResumo(tx, antiga, ortogonal(0)));

		/** Mesma cliente, conversa encerrada, vetor gravado — só não tem a ver. */
		expect(await naClinica((tx) => recuperarDaCliente(tx, ana, ortogonal(1)))).toEqual([]);

		/** E continua achável quando a pergunta encosta no assunto. */
		const perto = await naClinica((tx) => recuperarDaCliente(tx, ana, ortogonal(0)));
		expect(perto.map((l) => l.conversaId)).toEqual([antiga]);
	});

	it("não devolve conversa que ainda está aberta", async () => {
		const ana = await criarCliente("Ana Souza");
		const aberta = await naClinica((tx) =>
			abrirConversa(tx, { canal: "whatsapp_qr", origem: "real", clientId: ana }),
		);
		await naClinica(async (tx) => {
			await salvarResumo(tx, { conversaId: aberta.id, texto: "Em andamento.", ate: 1 });
			await gravarVetorDoResumo(tx, aberta.id, vetor(0.5));
		});

		expect(await naClinica((tx) => recuperarDaCliente(tx, ana, vetor(0.5)))).toEqual([]);
	});

	/** Encerrar duas vezes não muda a data: o primeiro carimbo é o que aconteceu. */
	it("encerra uma vez só", async () => {
		const c = await naClinica((tx) => abrirConversa(tx, { canal: "ensaio", origem: "ensaio" }));
		expect(await naClinica((tx) => encerrarConversa(tx, c.id))).toBe(true);
		expect(await naClinica((tx) => encerrarConversa(tx, c.id))).toBe(false);
	});
});

/** Um vetor de 1536 posições, todas iguais. Basta para exercitar a consulta. */
function vetor(v: number): number[] {
	return Array.from({ length: 1536 }, () => v);
}

/**
 * Dois vetores em ângulo reto: a similaridade de cosseno entre eles é zero.
 *
 * `vetor(a)` e `vetor(b)` apontam para o mesmo lado por construção, então dão
 * similaridade 1 qualquer que seja o número — não servem para exercitar um
 * piso. Estes servem: `ortogonal(0)` acende a primeira metade das posições,
 * `ortogonal(1)` acende a segunda, e nenhuma das duas encosta na outra.
 */
function ortogonal(metade: 0 | 1): number[] {
	return Array.from({ length: 1536 }, (_, i) => (i < 768 ? 1 - metade : metade));
}
