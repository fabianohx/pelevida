import { TEMPLATE_SCHEMA } from "@pelevia/db";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { NoCapacityError } from "./placement";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Controle e shard vivem no mesmo servidor de teste, em bancos separados. É o
 * suficiente: o que está sob teste é que são **duas conexões**, não que estejam
 * em duas máquinas.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) {
	throw new Error(
		"CONTROL_DATABASE_URL não está definida. `pnpm db:up` antes de rodar a integração.",
	);
}
const urlShard = base.replace(/\/[^/]+$/, "/pelevia_shard_prov");

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;

let control: Db;
let shard: Db;
let admin: Db;

const shardFor = () => shard;

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	await sql`drop database if exists pelevia_shard_prov`.execute(admin);
	await sql`create database pelevia_shard_prov`.execute(admin);

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shard = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;
}, 90_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists pelevia_shard_prov`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	await sql`delete from tenants`.execute(control);
	await sql`delete from datasources`.execute(control);
	const { rows } = await sql<{ nspname: string }>`
		select nspname from pg_namespace where nspname like 'clinic\\_%'
	`.execute(shard);
	for (const r of rows) {
		await sql`drop schema if exists ${sql.id(r.nspname)} cascade`.execute(shard);
	}
});

async function registrarShard(over: Record<string, unknown> = {}): Promise<void> {
	const v = { id: "shard-01", status: "active", accepting_new: true, max_tenants: 300, ...over };
	await sql`
		insert into datasources (id, host, database, secret_ref, status, accepting_new, max_tenants)
		values (${v.id}, 'localhost', 'pelevia_shard_prov', 'sm://t',
		        ${v.status}, ${v.accepting_new}, ${v.max_tenants})
	`.execute(control);
}

/**
 * A forma de um schema, lida do catálogo do Postgres: coluna com tipo, default,
 * nulidade; restrição; índice. É o "dump" da comparação — mais estável que a
 * saída textual do `pg_dump`, que carrega o nome do schema em cada linha.
 */
async function forma(schema: string): Promise<unknown> {
	const colunas = await sql`
		select table_name, column_name, data_type, is_nullable, column_default,
		       character_maximum_length, numeric_precision
		from information_schema.columns
		where table_schema = ${schema}
		order by table_name, column_name
	`.execute(shard);

	const restricoes = await sql`
		select c.conname, c.contype, pg_get_constraintdef(c.oid) as def
		from pg_constraint c
		join pg_namespace n on n.oid = c.connamespace
		where n.nspname = ${schema}
		order by c.conname
	`.execute(shard);

	const indices = await sql`
		select indexname, indexdef from pg_indexes
		where schemaname = ${schema} order by indexname
	`.execute(shard);

	// O nome do schema aparece dentro dos defaults e das definições; trocar por
	// um marcador é o que torna dois schemas diferentes comparáveis.
	const texto = JSON.stringify({
		colunas: colunas.rows,
		restricoes: restricoes.rows,
		indices: indices.rows,
	});
	return JSON.parse(texto.replaceAll(schema, "«schema»"));
}

describe("provisionamento", () => {
	it("cria o schema, aplica as migrações e registra no catálogo", async () => {
		await registrarShard();
		const loc = await provisionTenant({ name: "Ludmilla Rabelo Estética" }, undefined, {
			control,
			shardFor,
		});

		expect(loc.schema).toMatch(/^clinic_[0-9a-f]{6}$/);
		expect(loc.datasourceId).toBe("shard-01");

		/**
		 * Tabela e view são conferidas separadamente. Somar as duas numa lista
		 * só deixaria uma view passar por tabela — e `sales_revenue` existe
		 * justamente para não ser confundida com `sales`.
		 */
		const { rows } = await sql<{ table_name: string }>`
			select table_name from information_schema.tables
			where table_schema = ${loc.schema} and table_type = 'BASE TABLE'
			order by table_name
		`.execute(shard);
		expect(rows.map((r) => r.table_name)).toEqual([
			"agent_capabilities",
			"agent_rules",
			"agent_runs",
			"agent_tool_calls",
			"agents",
			"appointments",
			"attendances",
			"audit_log",
			"bundle_items",
			"bundles",
			"calendar_links",
			"channels",
			"client_field_defs",
			"client_field_values",
			"clients",
			"clinical_attachments",
			"clinical_records",
			"consent_links",
			"conversation_messages",
			"conversations",
			"dashboard_widgets",
			"data_subject_requests",
			"document_templates",
			"engine_settings",
			"external_blocks",
			"financial_entries",
			"import_runs",
			"invoices",
			"knowledge_chunks",
			"knowledge_sources",
			"kysely_migration",
			"kysely_migration_lock",
			"membership_events",
			"memberships",
			"message_types",
			"messages",
			"night_reports",
			"opportunities",
			"optout_requests",
			"outcomes",
			"package_consumptions",
			"packages",
			"plans",
			"platform_audit",
			"products",
			"professionals",
			"risk_texts",
			"sale_items",
			"sales",
			"services",
			"signed_documents",
			"stock_lots",
			"stock_movements",
			"style_examples",
			"suppliers",
			"waitlist_entries",
			"waitlist_notices",
			"waitlist_offers",
		]);

		const views = await sql<{ table_name: string }>`
			select table_name from information_schema.views
			where table_schema = ${loc.schema} order by table_name
		`.execute(shard);
		expect(views.rows.map((r) => r.table_name)).toEqual([
			"bundles_at_register",
			"daily_close",
			"local_stats",
			"membership_balances",
			"package_balances",
			"sale_items_revenue",
			"sales_revenue",
			"stock_balances",
		]);

		const t = await sql<{ schema_name: string; timezone: string }>`
			select schema_name, timezone from tenants where id = ${loc.tenantId}
		`.execute(control);
		expect(t.rows[0]?.schema_name).toBe(loc.schema);
		expect(t.rows[0]?.timezone).toBe("America/Sao_Paulo");
	});

	it("nenhuma tabela de clínica tem coluna clinic_id — o schema é o tenant", async () => {
		await registrarShard();
		const loc = await provisionTenant({ name: "C" }, undefined, { control, shardFor });

		const { rows } = await sql<{ column_name: string }>`
			select column_name from information_schema.columns
			where table_schema = ${loc.schema} and column_name in ('clinic_id','tenant_id')
		`.execute(shard);
		expect(rows).toEqual([]);
	});

	it("duas clínicas no mesmo shard não se enxergam", async () => {
		await registrarShard();
		const a = await provisionTenant({ name: "A" }, undefined, { control, shardFor });
		const b = await provisionTenant({ name: "B" }, undefined, { control, shardFor });
		expect(a.schema).not.toBe(b.schema);

		await sql`insert into ${sql.id(a.schema)}.clients (name) values ('Maria da A')`.execute(shard);
		const naB = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(b.schema)}.clients
		`.execute(shard);
		expect(Number(naB.rows[0]?.n)).toBe(0);
	});
});

describe("falha no meio não deixa rastro", () => {
	it("erro ao registrar no catálogo desfaz o schema inteiro", async () => {
		await registrarShard();

		/**
		 * O catálogo recusa a escrita de verdade, no servidor — que é o passo 2
		 * da ordem documentada em `provision.ts`. Um mock do cliente Kysely
		 * provaria só que o mock funciona; um trigger prova que a transação do
		 * shard desfaz quando o outro banco diz não.
		 */
		await sql`
			create or replace function tenants_recusa() returns trigger as $$
			begin raise exception 'catálogo caiu no meio do provisionamento'; end;
			$$ language plpgsql
		`.execute(control);
		await sql`
			create trigger tenants_recusa_trg before insert on tenants
			for each row execute function tenants_recusa()
		`.execute(control);

		const antes = await schemasDeClinica();

		try {
			await expect(
				provisionTenant({ name: "Vai Falhar" }, undefined, { control, shardFor }),
			).rejects.toThrow(/catálogo caiu/);

			// Nenhum schema parcial…
			expect(await schemasDeClinica()).toEqual(antes);
			// …e nenhuma linha em tenants.
			const t = await sql<{ n: string }>`select count(*) as n from tenants`.execute(control);
			expect(Number(t.rows[0]?.n)).toBe(0);
		} finally {
			await sql`drop trigger if exists tenants_recusa_trg on tenants`.execute(control);
		}
	});

	it("erro no meio das migrações também não deixa schema pela metade", async () => {
		await registrarShard();
		const antes = await schemasDeClinica();

		// Ocupa o nome que a primeira tentativa escolheria não é possível sem
		// saber o uuid; então quebramos o shard: uma conexão fechada falha no
		// meio do DDL, que é a falha "no meio do clone" do critério de aceite.
		const shardQuebrado = new Kysely({
			dialect: new PostgresDialect({
				pool: new Pool({ connectionString: `${urlShard}?options=-c%20statement_timeout%3D1` }),
			}),
			// biome-ignore lint/suspicious/noExplicitAny: inspeção crua
		}) as Kysely<any>;

		await expect(
			provisionTenant({ name: "Timeout" }, undefined, {
				control,
				shardFor: () => shardQuebrado,
			}),
		).rejects.toThrow();

		await shardQuebrado.destroy();
		expect(await schemasDeClinica()).toEqual(antes);
		const t = await sql<{ n: string }>`select count(*) as n from tenants`.execute(control);
		expect(Number(t.rows[0]?.n)).toBe(0);
	});
});

describe("colocação", () => {
	it("escolhe o shard menos carregado", async () => {
		await registrarShard({ id: "shard-01" });
		await registrarShard({ id: "shard-02" });
		await sql`
			insert into tenants (datasource_id, schema_name, name)
			values ('shard-01', 'clinic_aaaaaa', 'x'), ('shard-01', 'clinic_bbbbbb', 'y')
		`.execute(control);

		const loc = await provisionTenant({ name: "Nova" }, undefined, { control, shardFor });
		expect(loc.datasourceId).toBe("shard-02");
	});

	it("shard cheio não recebe clínica nova", async () => {
		await registrarShard({ id: "shard-01", max_tenants: 1 });
		await sql`
			insert into tenants (datasource_id, schema_name, name)
			values ('shard-01', 'clinic_aaaaaa', 'x')
		`.execute(control);

		await expect(
			provisionTenant({ name: "Nova" }, undefined, { control, shardFor }),
		).rejects.toThrow(NoCapacityError);
	});

	it("clínica fechada não conta para o teto", async () => {
		await registrarShard({ id: "shard-01", max_tenants: 1 });
		await sql`
			insert into tenants (datasource_id, schema_name, name, status)
			values ('shard-01', 'clinic_aaaaaa', 'x', 'closed')
		`.execute(control);

		const loc = await provisionTenant({ name: "Nova" }, undefined, { control, shardFor });
		expect(loc.datasourceId).toBe("shard-01");
	});

	it.each(["draining", "readonly", "offline"])("shard %s é ignorado", async (status) => {
		await registrarShard({ id: "shard-01", status });
		await expect(
			provisionTenant({ name: "Nova" }, undefined, { control, shardFor }),
		).rejects.toThrow(NoCapacityError);
	});

	it("accepting_new false é ignorado mesmo com o shard vazio", async () => {
		await registrarShard({ id: "shard-01", accepting_new: false });
		await expect(
			provisionTenant({ name: "Nova" }, undefined, { control, shardFor }),
		).rejects.toThrow(NoCapacityError);
	});
});

describe("template e schema provisionado são a mesma forma", () => {
	it("dumps idênticos", async () => {
		await registrarShard();
		await ensureTemplate(shard);
		const loc = await provisionTenant({ name: "Comparação" }, undefined, { control, shardFor });

		// Este é o critério que impede o template de virar ficção. Se um dia o
		// provisionamento ganhar um atalho, é aqui que aparece.
		expect(await forma(loc.schema)).toEqual(await forma(TEMPLATE_SCHEMA));
	});

	it("o template não guarda dado", async () => {
		await ensureTemplate(shard);
		const { rows } = await sql<{ n: string }>`
			select count(*) as n from ${sql.id(TEMPLATE_SCHEMA)}.clients
		`.execute(shard);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it("ensureTemplate é idempotente", async () => {
		await ensureTemplate(shard);
		const antes = await forma(TEMPLATE_SCHEMA);
		await ensureTemplate(shard);
		expect(await forma(TEMPLATE_SCHEMA)).toEqual(antes);
	});
});

async function schemasDeClinica(): Promise<string[]> {
	const { rows } = await sql<{ nspname: string }>`
		select nspname from pg_namespace where nspname like 'clinic\\_%' order by nspname
	`.execute(shard);
	return rows.map((r) => r.nspname);
}
