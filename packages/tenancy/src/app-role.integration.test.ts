import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { APP_ROLE, ensureAppRole } from "./app-role";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * A terceira defesa da tenancy: a aplicação conversa com o banco por um papel
 * que **não pode criar nada**. Uma injeção que chegue no banco consegue, no
 * pior caso, ler e escrever dado; não consegue criar um objeto dentro do
 * `search_path` de uma clínica, que seria sequestro de consulta.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_role";
const SENHA_APP = "senha-do-app-no-teste";
const u = new URL(base);
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);
const urlApp = `postgres://${APP_ROLE}:${SENHA_APP}@${u.hostname}:${u.port}/${NOME}`;

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let comoApp: Db;
let schema: string;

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

	await ensureAppRole(shard, SENHA_APP);
	await ensureTemplate(shard);

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-role', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);

	const loc = await provisionTenant({ name: "Clínica do Papel" }, "shard-role", {
		control,
		shardFor: () => shard,
	});
	schema = loc.schema;

	comoApp = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlApp, max: 2 }) }),
	});
}, 120_000);

afterAll(async () => {
	await comoApp?.destroy();
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await sql`drop role if exists ${sql.id(APP_ROLE)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

describe("o papel da aplicação não cria nada", () => {
	it.each(["public", "clinic_template"])("sem CREATE no schema %s", async (alvo) => {
		const { rows } = await sql<{ pode: boolean }>`
			select has_schema_privilege(${APP_ROLE}, ${alvo}, 'CREATE') as pode
		`.execute(shard);
		expect(rows[0]?.pode).toBe(false);
	});

	it("sem CREATE no schema da clínica", async () => {
		const { rows } = await sql<{ pode: boolean }>`
			select has_schema_privilege(${APP_ROLE}, ${schema}, 'CREATE') as pode
		`.execute(shard);
		expect(rows[0]?.pode).toBe(false);
	});

	it("sem CREATE no banco — nem schema novo ele inventa", async () => {
		const { rows } = await sql<{ pode: boolean }>`
			select has_database_privilege(${APP_ROLE}, ${NOME}, 'CREATE') as pode
		`.execute(shard);
		expect(rows[0]?.pode).toBe(false);
	});

	it("na prática: criar tabela conectado como a aplicação é recusado", async () => {
		// A checagem de privilégio acima pode estar certa e a realidade errada.
		await expect(
			sql`create table ${sql.id(schema)}.invasor (x int)`.execute(comoApp),
		).rejects.toThrow(/permission denied/i);
	});

	it("na prática: criar schema conectado como a aplicação é recusado", async () => {
		await expect(sql`create schema clinic_beef00`.execute(comoApp)).rejects.toThrow(
			/permission denied/i,
		);
	});
});

describe("mas a aplicação trabalha", () => {
	it("lê e escreve na clínica dela", async () => {
		await sql`set search_path to ${sql.id(schema)}`.execute(comoApp);
		await sql`insert into ${sql.id(schema)}.clients (name) values ('Maria')`.execute(comoApp);
		const { rows } = await sql<{ name: string }>`
			select name from ${sql.id(schema)}.clients
		`.execute(comoApp);
		expect(rows.map((r) => r.name)).toEqual(["Maria"]);
	});

	it("não apaga o log de auditoria, mesmo tendo DELETE na tabela", async () => {
		// O trigger de imutabilidade é do banco, não do papel — vale para
		// qualquer credencial, inclusive a de migração.
		await sql`
			insert into ${sql.id(schema)}.audit_log (action, entity) values ('teste', 'clients')
		`.execute(comoApp);
		await expect(sql`delete from ${sql.id(schema)}.audit_log`.execute(comoApp)).rejects.toThrow(
			/somente inserção/,
		);
	});

	it("tabela criada por migração futura já nasce acessível", async () => {
		// `alter default privileges` no provisionamento: sem isso, cada tabela
		// nova ficaria invisível para a aplicação até alguém lembrar de conceder.
		await sql`create table ${sql.id(schema)}.futura (x int)`.execute(shard);
		await expect(
			sql`insert into ${sql.id(schema)}.futura (x) values (1)`.execute(comoApp),
		).resolves.toBeDefined();
	});
});
