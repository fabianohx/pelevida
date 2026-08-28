import { TEMPLATE_SCHEMA, TENANT_MIGRATION_NAMES, TENANT_MIGRATIONS } from "@pelevia/db";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { MigrationGapError, migrateAll } from "./migrate";
import { ensureTemplate, provisionTenant } from "./provision";

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const nomes = ["pelevia_shard_mig_a", "pelevia_shard_mig_b"] as const;
const url = (n: string) => base.replace(/\/[^/]+$/, `/${n}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let admin: Db;
const shards = new Map<string, Db>();

const ALVO = TENANT_MIGRATION_NAMES.at(-1) as string;
/** Uma versão atrás do alvo: é o que o fan-out aceita migrar. */
const ANTERIOR = TENANT_MIGRATION_NAMES.at(-2) as string;

const deps = () => ({
	control,
	shardFor: (id: string) => shards.get(id) as Db,
});

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	for (const n of nomes) {
		await sql`drop database if exists ${sql.id(n)}`.execute(admin);
		await sql`create database ${sql.id(n)}`.execute(admin);
	}

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	shards.set(
		"shard-a",
		new Kysely({
			dialect: new PostgresDialect({ pool: new Pool({ connectionString: url(nomes[0]), max: 6 }) }),
		}),
	);
	shards.set(
		"shard-b",
		new Kysely({
			dialect: new PostgresDialect({ pool: new Pool({ connectionString: url(nomes[1]), max: 6 }) }),
		}),
	);
}, 120_000);

afterAll(async () => {
	for (const d of shards.values()) await d.destroy();
	await control?.destroy();
	for (const n of nomes)
		await sql`drop database if exists ${sql.id(n)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	await sql`delete from migration_runs`.execute(control);
	await sql`delete from tenants`.execute(control);
	await sql`delete from datasources`.execute(control);
	for (const [i, id] of ["shard-a", "shard-b"].entries()) {
		await sql`
			insert into datasources (id, host, database, secret_ref)
			values (${id}, 'localhost', ${nomes[i]}, 'sm://t')
		`.execute(control);
		const shard = shards.get(id) as Db;
		const { rows } = await sql<{ nspname: string }>`
			select nspname from pg_namespace where nspname ~ '^clinic_'
		`.execute(shard);
		for (const r of rows) await sql`drop schema ${sql.id(r.nspname)} cascade`.execute(shard);
	}
});

/** Cria N clínicas num shard, já na última versão. */
async function povoar(datasourceId: string, quantas: number): Promise<string[]> {
	const shard = shards.get(datasourceId) as Db;
	await ensureTemplate(shard);
	const out: string[] = [];
	for (let i = 0; i < quantas; i++) {
		const loc = await provisionTenant({ name: `C${i}` }, datasourceId, {
			control,
			shardFor: () => shard,
		});
		out.push(loc.schema);
	}
	return out;
}

/**
 * Desfaz as `quantas` últimas migrações de um schema, deixando-o "antigo".
 *
 * Usa o `down()` de cada migração em vez de derrubar tabela na mão: a lista de
 * objetos que cada migração cria cresce, e um helper que precisa ser atualizado
 * junto é um helper que vai ficar para trás.
 */
async function rebobinar(datasourceId: string, schema: string, quantas = 1): Promise<void> {
	const shard = shards.get(datasourceId) as Db;
	const aDesfazer = TENANT_MIGRATION_NAMES.slice(-quantas).reverse();

	for (const nome of aDesfazer) {
		const m = TENANT_MIGRATIONS[nome];
		if (!m?.down) throw new Error(`Migração ${nome} não tem down().`);

		// Pula o que já foi desfeito: o helper é chamado em cima de schemas em
		// estados diferentes, e desfazer duas vezes estoura no `alter table`.
		const { rows } = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(schema)}.kysely_migration where name = ${nome}
		`.execute(shard);
		if (Number(rows[0]?.n) === 0) continue;

		await shard.transaction().execute(async (tx) => {
			await sql`set local search_path to ${sql.id(schema)}, public`.execute(tx);
			await m.down?.(tx);
			await sql`delete from ${sql.id(schema)}.kysely_migration where name = ${nome}`.execute(tx);
		});
	}
}

/** As tabelas que existem num schema, para comparar antes e depois. */
async function tabelasDe(datasourceId: string, schema: string): Promise<string[]> {
	const shard = shards.get(datasourceId) as Db;
	const { rows } = await sql<{ table_name: string }>`
		select table_name from information_schema.tables
		where table_schema = ${schema} order by table_name
	`.execute(shard);
	return rows.map((r) => r.table_name);
}

/** As colunas que existem num schema, como `tabela.coluna`. */
async function colunasDe(datasourceId: string, schema: string): Promise<string[]> {
	const shard = shards.get(datasourceId) as Db;
	const { rows } = await sql<{ chave: string }>`
		select table_name || '.' || column_name as chave
		from information_schema.columns
		where table_schema = ${schema} order by 1
	`.execute(shard);
	return rows.map((r) => r.chave);
}

interface Sabotagem {
	/** O que foi ocupado no template para a migração bater nele. */
	objeto: string;
	/** Até onde migrar. Nem sempre é a última: veja `sabotarTemplate`. */
	alvo: string;
	/** Onde as clínicas devem continuar depois da falha. */
	anterior: string;
	/** Quantas migrações a sabotagem precisou desfazer. */
	desfeitas: number;
}

/** As restrições de um schema, como `tabela.restricao`. */
async function restricoesDe(datasourceId: string, schema: string): Promise<string[]> {
	const shard = shards.get(datasourceId) as Db;
	const { rows } = await sql<{ chave: string }>`
		select c.relname || '.' || t.conname as chave
		from pg_constraint t
		join pg_class c on c.oid = t.conrelid
		where t.connamespace = ${schema}::regnamespace order by 1
	`.execute(shard);
	return rows.map((r) => r.chave);
}

/**
 * Ocupa, no template, algo que a próxima migração vai criar.
 *
 * Descobre o quê comparando o schema antes e depois de rebobinar, em vez de
 * escrevê-lo à mão: um teste preso ao nome da última migração quebra toda vez
 * que uma migração nova entra, e o que ele deveria testar não mudou.
 *
 * Tabela, coluna **ou restrição**, nessa ordem. A primeira versão só sabia
 * sabotar tabela, e a primeira migração que só acrescenta coluna (0020) a
 * deixou sem saber o que fazer. A restrição entrou pelo mesmo motivo, em
 * `0027`: o terceiro passo do ciclo online-safe da regra 8 é exatamente uma
 * migração que só restringe, e ela vai se repetir.
 *
 * **E rebobina quantas forem precisas.** Existe migração que não cria objeto
 * nenhum: `0035` só acrescenta um valor a um enum, com `if not exists`, e é
 * idempotente por construção — não há nome a ocupar nem colisão a provocar. O
 * que o teste prova não é sobre a última migração, é sobre o template mandar em
 * todo mundo, então ele anda para trás até achar uma que dê para sabotar.
 */
async function sabotarTemplate(datasourceId: string): Promise<Sabotagem> {
	const shard = shards.get(datasourceId) as Db;
	const tabelasDepois = await tabelasDe(datasourceId, TEMPLATE_SCHEMA);
	const colunasDepois = await colunasDe(datasourceId, TEMPLATE_SCHEMA);
	const restricoesDepois = await restricoesDe(datasourceId, TEMPLATE_SCHEMA);

	let tabelasAntes: string[] = [];
	let colunasAntes: string[] = [];
	let restricoesAntes: string[] = [];
	let desfeitas = 0;

	/**
	 * O teto é baixo de propósito: se as cinco últimas migrações não criaram
	 * objeto nenhum, o problema é outro e vale o teste falhar dizendo isso.
	 */
	for (desfeitas = 1; desfeitas <= 5; desfeitas++) {
		await rebobinar(datasourceId, TEMPLATE_SCHEMA, desfeitas);
		tabelasAntes = await tabelasDe(datasourceId, TEMPLATE_SCHEMA);
		colunasAntes = await colunasDe(datasourceId, TEMPLATE_SCHEMA);
		restricoesAntes = await restricoesDe(datasourceId, TEMPLATE_SCHEMA);

		const achou =
			tabelasDepois.some((t) => !tabelasAntes.includes(t)) ||
			colunasDepois.some((c) => !colunasAntes.includes(c)) ||
			restricoesDepois.some((c) => !restricoesAntes.includes(c));
		if (achou) break;
	}

	/**
	 * O alvo da migração é a versão que a sabotagem alcança, e não a última.
	 *
	 * Rebobinar duas para achar o que sabotar deixaria as clínicas duas versões
	 * atrás, e o guarda online-safe recusa isso antes de tentar — o teste falharia
	 * pela trava certa, provando a coisa errada. Migrando até onde a sabotagem
	 * está, a distância volta a ser de uma versão e o que se prova é o template.
	 */
	const alvo = TENANT_MIGRATION_NAMES.at(-desfeitas) as string;
	const anterior = TENANT_MIGRATION_NAMES.at(-desfeitas - 1) as string;

	const tabelaNova = tabelasDepois.find((t) => !tabelasAntes.includes(t));
	if (tabelaNova) {
		await sql`create table ${sql.id(TEMPLATE_SCHEMA)}.${sql.id(tabelaNova)} (x int)`.execute(shard);
		return { objeto: tabelaNova, alvo, anterior, desfeitas };
	}

	const colunaNova = colunasDepois.find((c) => !colunasAntes.includes(c));
	if (colunaNova) {
		const [tabela, coluna] = colunaNova.split(".") as [string, string];
		await sql`
			alter table ${sql.id(TEMPLATE_SCHEMA)}.${sql.id(tabela)} add column ${sql.id(coluna)} int
		`.execute(shard);
		return { objeto: colunaNova, alvo, anterior, desfeitas };
	}

	const novaRestricao = restricoesDepois.find((c) => !restricoesAntes.includes(c));
	if (!novaRestricao) {
		throw new Error(
			"Nenhuma das cinco últimas migrações cria tabela, coluna ou restrição; escolha outra sabotagem.",
		);
	}

	/**
	 * `check (true)` é sempre satisfeito, então a sabotagem é o **nome** estar
	 * ocupado — que é exatamente o que faz a migração de verdade falhar.
	 */
	const [tabela, restricao] = novaRestricao.split(".") as [string, string];
	await sql`
		alter table ${sql.id(TEMPLATE_SCHEMA)}.${sql.id(tabela)}
			add constraint ${sql.id(restricao)} check (true)
	`.execute(shard);
	return { objeto: novaRestricao, alvo, anterior, desfeitas };
}

async function versaoDe(datasourceId: string, schema: string): Promise<string | null> {
	const shard = shards.get(datasourceId) as Db;
	const { rows } = await sql<{ name: string }>`
		select name from ${sql.id(schema)}.kysely_migration order by name desc limit 1
	`.execute(shard);
	return rows[0]?.name ?? null;
}

describe("fan-out", () => {
	it("template primeiro, depois as clínicas, e o run fica registrado", async () => {
		const esquemas = await povoar("shard-a", 3);
		await rebobinar("shard-a", TEMPLATE_SCHEMA);
		for (const s of esquemas) await rebobinar("shard-a", s);

		const rel = await migrateAll(deps(), { datasourceIds: ["shard-a"] });

		expect(rel.version).toBe(ALVO);
		expect(rel.porDatasource[0]).toMatchObject({
			datasourceId: "shard-a",
			status: "done",
			schemasTotal: 3,
			schemasDone: 3,
		});
		expect(await versaoDe("shard-a", TEMPLATE_SCHEMA)).toBe(ALVO);
		for (const s of esquemas) expect(await versaoDe("shard-a", s)).toBe(ALVO);

		const run = await sql<{ status: string; schemas_done: number }>`
			select status, schemas_done from migration_runs
			where version = ${ALVO} and datasource_id = 'shard-a'
		`.execute(control);
		expect(run.rows[0]).toMatchObject({ status: "done", schemas_done: 3 });
	});

	it("rodar de novo não aplica nada duas vezes", async () => {
		const esquemas = await povoar("shard-a", 3);
		await rebobinar("shard-a", TEMPLATE_SCHEMA);
		for (const s of esquemas) await rebobinar("shard-a", s);

		await migrateAll(deps(), { datasourceIds: ["shard-a"] });
		const segunda = await migrateAll(deps(), { datasourceIds: ["shard-a"] });

		// Todas já em dia: percorridas, nenhuma tocada.
		expect(segunda.porDatasource[0]).toMatchObject({ status: "done", jaEmDia: 3 });

		// E cada migração aparece uma vez só na escrituração.
		const shard = shards.get("shard-a") as Db;
		for (const s of esquemas) {
			const { rows } = await sql<{ name: string; n: string }>`
				select name, count(*) as n from ${sql.id(s)}.kysely_migration group by name
			`.execute(shard);
			for (const r of rows) expect(Number(r.n)).toBe(1);
		}
	});

	it("matar no meio e retomar leva todo mundo ao alvo, exatamente uma vez", async () => {
		const esquemas = await povoar("shard-a", 6);
		await rebobinar("shard-a", TEMPLATE_SCHEMA);
		for (const s of esquemas) await rebobinar("shard-a", s);

		// Interrompe depois do primeiro lote, como um Ctrl-C faria.
		await expect(
			migrateAll(
				{
					...deps(),
					onProgress: (_id, feitos) => {
						if (feitos >= 2) throw new Error("morreu no meio");
					},
				},
				{ datasourceIds: ["shard-a"], batchSize: 2 },
			),
		).resolves.toMatchObject({
			porDatasource: [expect.objectContaining({ status: "failed" })],
		});

		const parciais = await Promise.all(esquemas.map((s) => versaoDe("shard-a", s)));
		expect(parciais.filter((v) => v === ALVO).length).toBeGreaterThan(0);
		expect(parciais.filter((v) => v !== ALVO).length).toBeGreaterThan(0);

		// Retoma. A verdade é o kysely_migration de cada schema, não o contador.
		const rel = await migrateAll(deps(), { datasourceIds: ["shard-a"] });
		expect(rel.porDatasource[0]).toMatchObject({ status: "done", schemasDone: 6 });

		const shard = shards.get("shard-a") as Db;
		for (const s of esquemas) {
			expect(await versaoDe("shard-a", s)).toBe(ALVO);
			const { rows } = await sql<{ n: string }>`
				select count(*) as n from ${sql.id(s)}.kysely_migration where name = ${ALVO}
			`.execute(shard);
			expect(Number(rows[0]?.n)).toBe(1);
		}
	});
});

describe("o template é o para-choque", () => {
	it("template quebrado impede que qualquer clínica seja tocada", async () => {
		const esquemas = await povoar("shard-a", 3);
		const sab = await sabotarTemplate("shard-a");
		for (const s of esquemas) await rebobinar("shard-a", s, sab.desfeitas);

		const rel = await migrateAll(deps(), { datasourceIds: ["shard-a"], version: sab.alvo });
		expect(rel.porDatasource[0]?.status).toBe("failed");
		expect(rel.porDatasource[0]?.erro).toMatch(/Template de shard-a falhou/);
		expect(rel.porDatasource[0]?.erro).toMatch(/Nenhum schema de clínica foi tocado/);

		// E nenhuma clínica andou.
		for (const s of esquemas) expect(await versaoDe("shard-a", s)).toBe(sab.anterior);
	});

	it("um shard quebrado não impede o outro", async () => {
		const a = await povoar("shard-a", 2);
		const b = await povoar("shard-b", 2);
		const sab = await sabotarTemplate("shard-a");
		for (const s of a) await rebobinar("shard-a", s, sab.desfeitas);
		for (const s of [TEMPLATE_SCHEMA, ...b]) await rebobinar("shard-b", s, sab.desfeitas);

		const rel = await migrateAll(deps(), { version: sab.alvo });
		const porId = new Map(rel.porDatasource.map((d) => [d.datasourceId, d]));
		expect(porId.get("shard-a")?.status).toBe("failed");
		expect(porId.get("shard-b")?.status).toBe("done");
		for (const s of b) expect(await versaoDe("shard-b", s)).toBe(sab.alvo);
	});
});

describe("recusa de salto", () => {
	it("mais de uma versão atrás é recusa, antes de tocar em qualquer coisa", async () => {
		const esquemas = await povoar("shard-a", 2);
		for (const s of [TEMPLATE_SCHEMA, ...esquemas]) await rebobinar("shard-a", s);

		// Este fica DUAS atrás do alvo, que é o que o runner recusa.
		await rebobinar("shard-a", esquemas[0] as string, 2);

		const rel = await migrateAll(deps(), { datasourceIds: ["shard-a"] });
		expect(rel.porDatasource[0]?.status).toBe("failed");
		expect(rel.porDatasource[0]?.erro).toMatch(/mais de uma versão atrás/);

		// A recusa vem antes: nem o template andou.
		expect(await versaoDe("shard-a", TEMPLATE_SCHEMA)).toBe(ANTERIOR);
	});

	it("o erro explica o porquê, não só o quê", async () => {
		expect(new MigrationGapError([{ schema: "clinic_aaaaaa", atras: 2 }]).message).toMatch(
			/adiciona, preenche, restringe/,
		);
	});
});

describe("escala", () => {
	it("2 datasources × 50 schemas dentro do orçamento", async () => {
		const a = await povoar("shard-a", 50);
		const b = await povoar("shard-b", 50);
		for (const s of [TEMPLATE_SCHEMA, ...a]) await rebobinar("shard-a", s);
		for (const s of [TEMPLATE_SCHEMA, ...b]) await rebobinar("shard-b", s);

		const t0 = performance.now();
		const rel = await migrateAll(deps(), { batchSize: 25 });
		const segundos = (performance.now() - t0) / 1000;

		for (const d of rel.porDatasource) {
			expect(d.status).toBe("done");
			expect(d.schemasDone).toBe(50);
		}
		// Orçamento folgado de propósito: o que se quer detectar é uma
		// regressão de ordem de grandeza, não ruído de máquina.
		expect(segundos).toBeLessThan(60);
	}, 240_000);
});
