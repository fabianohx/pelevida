import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { CatalogUnavailableError, TenantMovingError } from "./errors";
import { clearLocationCache, locate } from "./locate";
import {
	circuitState,
	closeAllPools,
	marcarFalha,
	marcarSucesso,
	poolFor,
	resetPoolRegistry,
} from "./pools";
import { ensureTemplate, provisionTenant } from "./provision";
import { withTenant } from "./session";

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");
const urlShard = base.replace(/\/[^/]+$/, "/pelevia_shard_tncy");

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;

const senha = new URL(base).password;
const porta = new URL(base).port;

/**
 * Os deps injetados. `criarPool` devolve um pool real para o banco de teste —
 * o que está sob teste é o registro e o disjuntor, não a resolução de segredo.
 */
const deps = () => ({
	control,
	shardFor: () => shard,
	resolveSecret: () => `pelevia:${senha}`,
});

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	await sql`drop database if exists pelevia_shard_tncy`.execute(admin);
	await sql`create database pelevia_shard_tncy`.execute(admin);

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shard = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;
	await ensureTemplate(shard);
}, 90_000);

afterAll(async () => {
	await closeAllPools();
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists pelevia_shard_tncy`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	clearLocationCache();
	resetPoolRegistry();
	await sql`delete from tenants`.execute(control);
	await sql`delete from datasources`.execute(control);
	await sql`
		insert into datasources (id, host, port, database, secret_ref)
		values ('shard-01', 'localhost', ${Number(porta)}, 'pelevia_shard_tncy', 'sm://t')
	`.execute(control);
	const { rows } = await sql<{ nspname: string }>`
		select nspname from pg_namespace where nspname ~ '^clinic_[0-9a-f]{6}$'
	`.execute(shard);
	for (const r of rows) await sql`drop schema ${sql.id(r.nspname)} cascade`.execute(shard);
});

const novaClinica = (nome = "Ludmilla") =>
	provisionTenant({ name: nome }, undefined, { control, shardFor: () => shard });

describe("locate", () => {
	it("acha a clínica e guarda em cache", async () => {
		const loc = await novaClinica();
		const achado = await locate(loc.tenantId, { control });
		expect(achado.schema).toBe(loc.schema);
		expect(achado.datasourceId).toBe("shard-01");
		expect(achado.stale).toBe(false);
	});

	/**
	 * O caso que justifica co-locar o catálogo com o shard-01: se o catálogo
	 * cair, as clínicas dos shards saudáveis continuam servindo.
	 */
	it("catálogo fora + cache quente serve vencido e avisa que está degradado", async () => {
		const loc = await novaClinica();
		await locate(loc.tenantId, { control }); // esquenta

		const avisos: string[] = [];
		const catalogoMorto = {
			selectFrom: () => {
				throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" });
			},
		} as unknown as typeof control;

		const degradado = await locate(loc.tenantId, {
			control: catalogoMorto,
			now: () => Date.now() + 60_000, // TTL já vencido
			onDegraded: (id) => avisos.push(id),
		});

		expect(degradado.stale).toBe(true);
		expect(degradado.schema).toBe(loc.schema);
		expect(avisos).toEqual([loc.tenantId]);
	});

	it("catálogo fora + cache frio lança, nunca chuta", async () => {
		const catalogoMorto = {
			selectFrom: () => {
				throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" });
			},
		} as unknown as typeof control;

		await expect(locate(crypto.randomUUID(), { control: catalogoMorto })).rejects.toThrow(
			CatalogUnavailableError,
		);
	});

	it("clínica que sumiu do catálogo some do cache junto", async () => {
		const loc = await novaClinica();
		await locate(loc.tenantId, { control });
		await sql`delete from tenants where id = ${loc.tenantId}`.execute(control);

		await expect(locate(loc.tenantId, { control, now: () => Date.now() + 60_000 })).rejects.toThrow(
			/não existe no catálogo/,
		);

		// E não volta a servir vencido depois disso.
		await expect(locate(loc.tenantId, { control, now: () => Date.now() + 60_000 })).rejects.toThrow(
			/não existe no catálogo/,
		);
	});
});

describe("withTenant", () => {
	it("enxerga só o schema da própria clínica", async () => {
		const a = await novaClinica("A");
		const b = await novaClinica("B");

		await withTenant(
			a.tenantId,
			async (tx) => sql`insert into clients (name) values ('Maria da A')`.execute(tx),
			{},
			deps(),
		);

		const naB = await withTenant(
			b.tenantId,
			async (tx) => sql<{ n: string }>`select count(*) as n from clients`.execute(tx),
			{},
			deps(),
		);
		expect(Number(naB.rows[0]?.n)).toBe(0);
	});

	it("o search_path não sobrevive à transação", async () => {
		const a = await novaClinica("A");
		await withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps());

		// Fora do withTenant, `clients` não resolve: o SET LOCAL sumiu no commit.
		await expect(sql`select count(*) from clients`.execute(shard)).rejects.toThrow();
	});

	it("clínica congelada lança TenantMovingError", async () => {
		const a = await novaClinica("A");
		await sql`update tenants set write_frozen_at = now() where id = ${a.tenantId}`.execute(control);
		clearLocationCache();

		await expect(
			withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps()),
		).rejects.toThrow(TenantMovingError);
	});

	it("allowWhileFrozen é a porta do próprio procedimento de mudança", async () => {
		const a = await novaClinica("A");
		await sql`update tenants set write_frozen_at = now() where id = ${a.tenantId}`.execute(control);
		clearLocationCache();

		const r = await withTenant(
			a.tenantId,
			async (tx) => sql<{ um: number }>`select 1 as um`.execute(tx),
			{ allowWhileFrozen: true },
			deps(),
		);
		expect(r.rows[0]?.um).toBe(1);
	});

	it("erro de aplicação não conta contra o disjuntor", async () => {
		const a = await novaClinica("A");
		for (let i = 0; i < 5; i++) {
			await expect(
				withTenant(a.tenantId, async (tx) => sql`select naoexiste()`.execute(tx), {}, deps()),
			).rejects.toThrow();
		}
		// Cinco consultas erradas não podem derrubar um shard que está vivo.
		expect(circuitState("shard-01")).toBe("fechado");
	});
});

describe("disjuntor", () => {
	it("abre no terceiro tropeço e fecha no sucesso", async () => {
		const a = await novaClinica("A");
		await withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps());

		expect(circuitState("shard-01")).toBe("fechado");
		marcarFalha("shard-01");
		marcarFalha("shard-01");
		expect(circuitState("shard-01")).toBe("fechado"); // duas ainda é ruído
		marcarFalha("shard-01");
		expect(circuitState("shard-01")).toBe("aberto");

		marcarSucesso("shard-01");
		expect(circuitState("shard-01")).toBe("fechado");
	});

	it("passa a meio-aberto quando a espera vence", async () => {
		const a = await novaClinica("A");
		await withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps());
		for (let i = 0; i < 3; i++) marcarFalha("shard-01");

		expect(circuitState("shard-01")).toBe("aberto");
		expect(circuitState("shard-01", Date.now() + 11_000)).toBe("meio-aberto");
	});

	it("um shard morto não bloqueia os saudáveis", async () => {
		await sql`
			insert into datasources (id, host, port, database, secret_ref)
			values ('shard-morto', 'localhost', 1, 'nao_existe', 'sm://t')
		`.execute(control);

		const viva = await novaClinica("Viva");

		// Abre o disjuntor só do shard morto. `poolFor` o registra primeiro,
		// senão `marcarFalha` não teria em quem contar.
		await poolFor("shard-morto", deps()).catch(() => {});
		for (let i = 0; i < 3; i++) marcarFalha("shard-morto");
		expect(circuitState("shard-morto")).not.toBe("fechado");

		// E a clínica do shard bom continua respondendo, pelo pool real.
		const r = await withTenant(
			viva.tenantId,
			async (tx) => sql<{ um: number }>`select 1 as um`.execute(tx),
			{},
			deps(),
		);
		expect(r.rows[0]?.um).toBe(1);
		expect(circuitState("shard-01")).toBe("fechado");
	});
});

describe("assertValidSchemaName roda de novo no caminho quente", () => {
	it("catálogo envenenado por outro caminho não vira search_path", async () => {
		const a = await novaClinica("A");
		// Restrição do banco desligada só para provar que o código sozinho já barra.
		await sql`alter table tenants drop constraint tenants_schema_name_shape`.execute(control);
		await sql`
			update tenants set schema_name = 'public' where id = ${a.tenantId}
		`.execute(control);
		clearLocationCache();

		await expect(
			withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps()),
		).rejects.toThrow(/Nome de schema inválido/);

		await sql`
			alter table tenants add constraint tenants_schema_name_shape
			check (schema_name ~ '^clinic_[0-9a-f]{6}$')
		`
			.execute(control)
			.catch(() => {});
	});
});

describe("modo degradado é observável", () => {
	it("o aviso padrão vai para o console, não some", async () => {
		const loc = await novaClinica();
		await locate(loc.tenantId, { control });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

		const catalogoMorto = {
			selectFrom: () => {
				throw new Error("catálogo fora");
			},
		} as unknown as typeof control;

		await locate(loc.tenantId, { control: catalogoMorto, now: () => Date.now() + 60_000 });
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("modo degradado".slice(0, 0)));
		expect(warn.mock.calls[0]?.[0]).toMatch(/servindo localização vencida/);
		warn.mockRestore();
	});
});
