import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { lerCustoPorMes, lerExecucoes } from "./base-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * As travas de agente que moram no banco.
 *
 * O catálogo de capacidades e a decisão de permissão estão em `@pelevia/core` e
 * já têm teste sem infraestrutura. O que só aparece aqui é o que o Postgres
 * impede mesmo que alguém escreva direto na tabela.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_agents";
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
		values ('shard-ag', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-ag", { control, shardFor: () => shard })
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
	// Ordem importa: `agent_runs` referencia `agents` **sem** cascade, porque
	// apagar um agente com histórico tem que doer em vez de sumir com a prova.
	await naClinica(async (tx) => {
		await sql`delete from agent_tool_calls`.execute(tx);
		await sql`delete from agent_runs`.execute(tx);
		await sql`delete from knowledge_sources`.execute(tx);
		await sql`delete from agents`.execute(tx);
	});
});

const criar = (v: { provenance: string; name: string; builtin_key?: string | null }) =>
	naClinica((tx) =>
		sql<{ id: string }>`
			insert into agents (provenance, name, builtin_key)
			values (${v.provenance}::agent_provenance, ${v.name}, ${v.builtin_key ?? null})
			returning id
		`.execute(tx),
	);

describe("procedência é estrutural, não convenção", () => {
	it("agente embutido precisa de chave estável", async () => {
		await expect(criar({ provenance: "builtin", name: "Motor" })).rejects.toThrow(
			/agents_builtin_tem_chave/,
		);
		await expect(
			criar({ provenance: "builtin", name: "Motor", builtin_key: "engine.nightly" }),
		).resolves.toBeDefined();
	});

	it("agente da clínica não pode se declarar embutido", async () => {
		/**
		 * O caminho que a restrição fecha é escrever direto no banco. Sem ela,
		 * uma linha com `provenance = 'tenant'` e uma chave de embutido passaria
		 * a ser tratada como nossa.
		 */
		await expect(
			criar({ provenance: "tenant", name: "Meu agente", builtin_key: "engine.nightly" }),
		).rejects.toThrow(/agents_builtin_tem_chave/);
	});

	it("duas clínicas podem ter o mesmo agente embutido, porque o schema é o tenant", async () => {
		await criar({ provenance: "builtin", name: "Motor", builtin_key: "engine.nightly" });
		const outra = (
			await provisionTenant({ name: "Outra" }, "shard-ag", { control, shardFor: () => shard })
		).schema;
		await expect(
			shard.transaction().execute(async (tx) => {
				await sql`set local search_path to ${sql.id(outra)}, public`.execute(tx);
				return sql`
					insert into agents (provenance, name, builtin_key)
					values ('builtin'::agent_provenance, 'Motor', 'engine.nightly')
				`.execute(tx);
			}),
		).resolves.toBeDefined();
	});
});

describe("o registro de execução", () => {
	it("guarda custo em milicentavos desde a primeira execução", async () => {
		// Medir a partir da pergunta é medir a partir do problema.
		const a = (await criar({ provenance: "tenant", name: "Dúvida" })).rows[0]?.id;
		await naClinica((tx) =>
			sql`
				insert into agent_runs (agent_id, outcome, tokens_in, tokens_out, cost_millicents)
				values (${a}, 'ok', 1200, 300, 4567)
			`.execute(tx),
		);
		const { rows } = await naClinica((tx) =>
			sql<{ cost_millicents: number }>`select cost_millicents from agent_runs`.execute(tx),
		);
		expect(rows[0]?.cost_millicents).toBe(4567);
	});

	it("desfecho fora da lista é recusado", async () => {
		const a = (await criar({ provenance: "tenant", name: "X" })).rows[0]?.id;
		await expect(
			naClinica((tx) =>
				sql`insert into agent_runs (agent_id, outcome) values (${a}, 'talvez')`.execute(tx),
			),
		).rejects.toThrow(/agent_runs_outcome_known/);
	});

	it("chamada recusada fica gravada, e é consultável", async () => {
		/**
		 * O índice parcial existe para esta consulta: prompt de clínica batendo
		 * repetidamente num trilho é o sinal que se quer ver, e ele só existe se
		 * a recusa não for descartada.
		 */
		const a = (await criar({ provenance: "tenant", name: "X" })).rows[0]?.id;
		const run = await naClinica((tx) =>
			sql<{ id: string }>`
				insert into agent_runs (agent_id, outcome) values (${a}, 'ok') returning id
			`.execute(tx),
		);
		await naClinica((tx) =>
			sql`
				insert into agent_tool_calls (run_id, capability, permitted, outcome)
				values (${run.rows[0]?.id}, 'finance.read', false, 'Dinheiro é sempre de uma pessoa.')
			`.execute(tx),
		);

		const { rows } = await naClinica((tx) =>
			sql<{ capability: string; outcome: string }>`
				select capability, outcome from agent_tool_calls where permitted = false
			`.execute(tx),
		);
		expect(rows[0]).toMatchObject({ capability: "finance.read" });
		expect(rows[0]?.outcome).toMatch(/Dinheiro/);
	});

	it("agente com histórico de execução não pode ser apagado", async () => {
		const a = (await criar({ provenance: "tenant", name: "X" })).rows[0]?.id;
		const run = await naClinica((tx) =>
			sql<{ id: string }>`
				insert into agent_runs (agent_id, outcome) values (${a}, 'ok') returning id
			`.execute(tx),
		);
		await naClinica((tx) =>
			sql`
				insert into agent_tool_calls (run_id, capability, permitted)
				values (${run.rows[0]?.id}, 'agenda.read', true)
			`.execute(tx),
		);

		// `agent_runs` referencia sem cascade de propósito: apagar um agente com
		// histórico tem que doer.
		await expect(
			naClinica((tx) => sql`delete from agents where id = ${a}`.execute(tx)),
		).rejects.toThrow(/violates foreign key/);
	});
});

/**
 * Os leitores da tela de Execuções.
 *
 * Os testes acima escrevem SQL cru e por isso sempre usaram os nomes certos das
 * colunas — o leitor do repositório usava outros seis, e ninguém percebeu
 * porque nenhum teste o chamava. A tela devolvia 500 desde o dia em que foi
 * escrita. Um teste que grava pelo banco e **lê pelo repositório** é o único
 * que pega esse tipo de deriva.
 */
describe("a tela de execuções lê o que o banco guardou", () => {
	it("devolve estado, tokens, custo e as chamadas recusadas", async () => {
		const a = (await criar({ provenance: "tenant", name: "Revisor" })).rows[0]?.id;
		const run = await naClinica((tx) =>
			sql<{ id: string }>`
				insert into agent_runs (agent_id, outcome, tokens_in, tokens_out, cost_millicents, detail)
				values (${a}, 'blocked', 900, 120, 3300, '{"erro":"Guarda-corpo barrou o texto."}'::jsonb)
				returning id
			`.execute(tx),
		);
		await naClinica((tx) =>
			sql`
				insert into agent_tool_calls (run_id, capability, permitted, outcome)
				values (${run.rows[0]?.id}, 'agenda.read', true, null),
				       (${run.rows[0]?.id}, 'finance.read', false, 'Dinheiro é sempre de uma pessoa.')
			`.execute(tx),
		);

		const [execucao] = await naClinica((tx) => lerExecucoes(tx));

		expect(execucao).toMatchObject({
			agente: "Revisor",
			estado: "blocked",
			tokensEntrada: 900,
			tokensSaida: 120,
			custoMillicents: 3300,
			erro: "Guarda-corpo barrou o texto.",
		});
		expect(execucao?.chamadas).toHaveLength(2);
		expect(execucao?.chamadas.find((c) => c.recusada)).toMatchObject({
			capacidade: "finance.read",
			motivo: "Dinheiro é sempre de uma pessoa.",
		});
	});

	/** Execução sem desfecho está rodando, e a tela tem rótulo para isso. */
	it("execução ainda aberta vira 'running', não nulo", async () => {
		const a = (await criar({ provenance: "tenant", name: "Revisor" })).rows[0]?.id;
		await naClinica((tx) => sql`insert into agent_runs (agent_id) values (${a})`.execute(tx));

		const [execucao] = await naClinica((tx) => lerExecucoes(tx));
		expect(execucao?.estado).toBe("running");
		expect(execucao?.erro).toBeNull();
	});

	it("o custo do mês soma os milicentavos das execuções", async () => {
		const a = (await criar({ provenance: "tenant", name: "Revisor" })).rows[0]?.id;
		await naClinica((tx) =>
			sql`
				insert into agent_runs (agent_id, outcome, cost_millicents)
				values (${a}, 'ok', 1500), (${a}, 'ok', 2500)
			`.execute(tx),
		);

		const [mes] = await naClinica((tx) => lerCustoPorMes(tx));
		expect(mes).toMatchObject({ execucoes: 2, custoMillicents: 4000 });
	});
});

describe("o acervo privado de um agente", () => {
	it("some junto com o agente", async () => {
		const a = (await criar({ provenance: "tenant", name: "X" })).rows[0]?.id;
		await naClinica((tx) =>
			sql`
				insert into knowledge_sources (kind, title, agent_id)
				values ('prompt'::knowledge_kind, 'Prompt do agente', ${a})
			`.execute(tx),
		);
		await naClinica((tx) => sql`delete from agents where id = ${a}`.execute(tx));

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from knowledge_sources`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it("fonte apontando para agente inexistente é recusada", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into knowledge_sources (kind, title, agent_id)
					values ('prompt'::knowledge_kind, 'Órfã', ${crypto.randomUUID()})
				`.execute(tx),
			),
		).rejects.toThrow(/ks_agente_existe/);
	});
});
