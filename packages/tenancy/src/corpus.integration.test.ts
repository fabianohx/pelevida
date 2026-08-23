import { CLASSES_DE_PRIVACIDADE, ESTADOS_DE_INGESTAO } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O acervo, contra um Postgres com pgvector de verdade.
 *
 * O que está sob teste aqui não é CRUD: é que **não existe caminho** para um
 * trecho não classificado ficar recuperável, e que o acervo de uma clínica não
 * encosta no de outra.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_corpus";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let a: string;
let b: string;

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
		values ('shard-corpus', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);

	a = (
		await provisionTenant({ name: "Clínica A" }, "shard-corpus", { control, shardFor: () => shard })
	).schema;
	b = (
		await provisionTenant({ name: "Clínica B" }, "shard-corpus", { control, shardFor: () => shard })
	).schema;
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	for (const s of [a, b]) {
		await sql`delete from ${sql.id(s)}.knowledge_sources`.execute(shard);
		await sql`delete from ${sql.id(s)}.agents`.execute(shard);
	}
});

/**
 * Roda com o `search_path` da clínica, como a aplicação faz.
 *
 * Os tipos enum são criados **dentro** de cada schema de clínica, e não no
 * `public`. É de propósito: um enum compartilhado pelo shard mudaria para todas
 * as clínicas de uma vez, e o fan-out da Task 9 é retomável em lotes — no meio
 * de uma migração elas estão em versões diferentes. O preço é que consulta crua
 * precisa do `search_path`, exatamente como o `withTenant` faz em produção.
 */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function comSchema<T>(schema: string, fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(schema)}, public`.execute(tx);
		return fn(tx);
	});
}

/** Um agente da clínica, para as fontes de camada privada terem a quem pertencer. */
async function criarAgente(schema: string, nome: string): Promise<string> {
	return comSchema(schema, async (tx) => {
		const { rows } = await sql<{ id: string }>`
			insert into agents (provenance, name) values ('tenant'::agent_provenance, ${nome})
			returning id
		`.execute(tx);
		return rows[0]?.id as string;
	});
}

const criarFonte = (schema: string, over: Record<string, unknown> = {}) => {
	const v = {
		kind: "document",
		title: "Tabela de preços 2026",
		state: "pending",
		privacy: "unclassified",
		agent_id: null,
		state_detail: null,
		...over,
	};
	return comSchema(schema, (tx) =>
		sql<{ id: string }>`
			insert into knowledge_sources (kind, title, state, privacy, agent_id, state_detail)
			values (${v.kind}::knowledge_kind, ${v.title}, ${v.state}::ingest_state,
			        ${v.privacy}::privacy_class, ${v.agent_id}, ${v.state_detail})
			returning id
		`.execute(tx),
	);
};

/**
 * O vocabulário do banco e o do código são o mesmo, ou o build quebra.
 *
 * Este teste nasceu de um bug real: a tela declarava
 * `EstadoDaFonte = "pending" | "indexing" | "ready" | ...` e montava um
 * `Record<EstadoDaFonte, string>` sobre ele. Nem `indexing` nem `ready` jamais
 * existiram no enum. O `Record` parecia exaustivo — ele é exaustivo **sobre a
 * união errada** — e o resultado era rótulo vazio para toda fonte de fato
 * indexada. Não apareceu em teste nenhum porque nada nunca tirou uma fonte de
 * `pending`.
 *
 * A lição é que `Record<Uniao, T>` só protege quando a união é verdadeira. Aqui
 * a verdade mora no `pg_enum`, então é contra ele que se compara.
 */
describe("o enum do banco e a lista do código dizem a mesma coisa", () => {
	const rotulos = async (enumType: string): Promise<string[]> => {
		const { rows } = await sql<{ enumlabel: string }>`
			select e.enumlabel
			from pg_enum e
			join pg_type t on t.oid = e.enumtypid
			join pg_namespace n on n.oid = t.typnamespace
			where t.typname = ${enumType} and n.nspname = ${a}
			order by e.enumlabel
		`.execute(shard);
		return rows.map((r) => r.enumlabel);
	};

	it("ingest_state é exatamente ESTADOS_DE_INGESTAO", async () => {
		expect(await rotulos("ingest_state")).toEqual([...ESTADOS_DE_INGESTAO].sort());
	});

	it("privacy_class é exatamente CLASSES_DE_PRIVACIDADE", async () => {
		expect(await rotulos("privacy_class")).toEqual([...CLASSES_DE_PRIVACIDADE].sort());
	});
});

describe("o acervo é da clínica, não da plataforma", () => {
	it("cada clínica tem as próprias tabelas, e nenhuma é compartilhada", async () => {
		const { rows } = await sql<{ table_schema: string }>`
			select table_schema from information_schema.tables
			where table_name = 'knowledge_chunks' order by table_schema
		`.execute(shard);
		expect(rows.map((r) => r.table_schema)).toEqual([a, b, "clinic_template"].sort());
	});

	it("a extensão vector mora no public, e não dentro de um schema de clínica", async () => {
		/**
		 * Instalada dentro da primeira clínica, a segunda encontraria o `if not
		 * exists` satisfeito e falharia com `type "vector" does not exist`.
		 */
		const { rows } = await sql<{ nspname: string }>`
			select n.nspname from pg_extension e
			join pg_namespace n on n.oid = e.extnamespace where e.extname = 'vector'
		`.execute(shard);
		expect(rows[0]?.nspname).toBe("public");
	});

	it("o acervo de uma não aparece na outra", async () => {
		await criarFonte(a, { title: "Protocolo da A" });
		const naB = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(b)}.knowledge_sources
		`.execute(shard);
		expect(Number(naB.rows[0]?.n)).toBe(0);
	});
});

describe("nada vira recuperável sem ser classificado", () => {
	it("o banco recusa `indexed` com privacidade `unclassified`", async () => {
		// A regra existe no código também. As duas: a do código pode ser
		// esquecida num caminho novo; a do banco, não.
		await expect(criarFonte(a, { state: "indexed", privacy: "unclassified" })).rejects.toThrow(
			/ks_indexed_exige_classificacao/,
		);
	});

	it.each(["public", "sensitive"])("aceita `indexed` classificado como %s", async (privacy) => {
		await expect(criarFonte(a, { state: "indexed", privacy })).resolves.toBeDefined();
	});

	it("quarentena sem motivo é recusada", async () => {
		// Fonte em quarentena sem explicação é uma fonte que a clínica não sabe
		// como consertar.
		await expect(criarFonte(a, { state: "quarantined" })).rejects.toThrow(
			/ks_quarentena_tem_motivo/,
		);
		await expect(
			criarFonte(a, { state: "quarantined", state_detail: "PDF ilegível" }),
		).resolves.toBeDefined();
	});
});

describe("as duas camadas do acervo", () => {
	it("agent_id nulo é a camada global", async () => {
		await criarFonte(a, { title: "Prompt-mestre", kind: "prompt", agent_id: null });
		const { rows } = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(a)}.knowledge_sources where agent_id is null
		`.execute(shard);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	it("agent_id preenchido é camada privada, e soma à global", async () => {
		// Agente de verdade: desde a Task 12g, `agent_id` tem chave estrangeira.
		const agente = await criarAgente(a, "Dúvida de horário");
		await criarFonte(a, { title: "Global" });
		await criarFonte(a, { title: "Do agente", agent_id: agente });

		const { rows } = await sql<{ title: string }>`
			select title from ${sql.id(a)}.knowledge_sources
			where agent_id is null or agent_id = ${agente}
			order by title
		`.execute(shard);
		expect(rows.map((r) => r.title)).toEqual(["Do agente", "Global"]);
	});
});

describe("os trechos", () => {
	it("carregam a privacidade na própria linha, sem precisar de join", async () => {
		/**
		 * Desnormalizado de propósito: a recuperação é o caminho mais quente e é
		 * onde o erro é invisível. Segurança como propriedade da linha
		 * selecionada é o que impede um join esquecido de vazar.
		 */
		const f = await criarFonte(a, { state: "indexed", privacy: "sensitive" });
		const id = f.rows[0]?.id;
		await comSchema(a, (tx) =>
			sql`
				insert into knowledge_chunks (source_id, ordinal, body, privacy)
				values (${id}, 0, 'texto sensível', 'sensitive'::privacy_class)
			`.execute(tx),
		);

		const { rows } = await sql<{ privacy: string }>`
			select privacy from ${sql.id(a)}.knowledge_chunks
		`.execute(shard);
		expect(rows[0]?.privacy).toBe("sensitive");
	});

	it("aceitam embedding de 1536 dimensões", async () => {
		const f = await criarFonte(a, { state: "indexed", privacy: "public" });
		const vetor = `[${Array.from({ length: 1536 }, () => 0.1).join(",")}]`;
		await expect(
			comSchema(a, (tx) =>
				sql`
					insert into knowledge_chunks (source_id, ordinal, body, privacy, embedding)
					values (${f.rows[0]?.id}, 0, 'ok', 'public'::privacy_class, ${vetor}::vector)
				`.execute(tx),
			),
		).resolves.toBeDefined();
	});

	it("recusam embedding de dimensão errada", async () => {
		const f = await criarFonte(a, { state: "indexed", privacy: "public" });
		await expect(
			comSchema(a, (tx) =>
				sql`
					insert into knowledge_chunks (source_id, ordinal, body, privacy, embedding)
					values (${f.rows[0]?.id}, 0, 'ok', 'public'::privacy_class, '[1,2,3]'::vector)
				`.execute(tx),
			),
		).rejects.toThrow(/expected 1536 dimensions/);
	});

	it("somem junto com a fonte", async () => {
		const f = await criarFonte(a, { state: "indexed", privacy: "public" });
		await comSchema(a, (tx) =>
			sql`
				insert into knowledge_chunks (source_id, ordinal, body, privacy)
				values (${f.rows[0]?.id}, 0, 'x', 'public'::privacy_class)
			`.execute(tx),
		);
		await sql`delete from ${sql.id(a)}.knowledge_sources where id = ${f.rows[0]?.id}`.execute(
			shard,
		);

		const { rows } = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(a)}.knowledge_chunks
		`.execute(shard);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it("não aceitam dois trechos com o mesmo ordinal na mesma fonte", async () => {
		const f = await criarFonte(a, { state: "indexed", privacy: "public" });
		const inserir = () =>
			comSchema(a, (tx) =>
				sql`
					insert into knowledge_chunks (source_id, ordinal, body, privacy)
					values (${f.rows[0]?.id}, 0, 'x', 'public'::privacy_class)
				`.execute(tx),
			);
		await inserir();
		await expect(inserir()).rejects.toThrow(/kc_fonte_ordinal/);
	});
});
