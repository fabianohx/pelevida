import { TEMPLATE_SCHEMA } from "@pelevia/db";
import { type Kysely, sql } from "kysely";
import { assertValidSchemaName, type SchemaName } from "./schema-name";

/**
 * O papel de banco que a aplicação usa em tempo de requisição.
 *
 * Ele **não tem `CREATE`** em lugar nenhum do shard. Quem cria schema e tabela
 * é a migração, com outra credencial, num processo separado. Sem essa
 * separação, uma injeção que chegue no banco pode criar objeto — e um objeto
 * criado por atacante dentro do `search_path` de uma clínica é sequestro de
 * consulta, não só leitura indevida.
 *
 * Nome fixo em vez de configurável: um papel por ambiente é a coisa que alguém
 * erra ao copiar configuração entre homologação e produção.
 */
export const APP_ROLE = "pelevia_app";

/** Só o que a aplicação faz em requisição. Sem DDL, sem TRUNCATE. */
const DML = "select, insert, update, delete";

export async function ensureAppRole(
	// biome-ignore lint/suspicious/noExplicitAny: DDL administrativo
	shard: Kysely<any>,
	senha: string,
): Promise<void> {
	await sql`
		do $$
		begin
			if not exists (select 1 from pg_roles where rolname = ${sql.lit(APP_ROLE)}) then
				execute format('create role %I login', ${sql.lit(APP_ROLE)});
			end if;
		end $$
	`.execute(shard);

	await sql`alter role ${sql.id(APP_ROLE)} with password ${sql.lit(senha)}`.execute(shard);

	// O `public` do Postgres 15+ já não é gravável por todos, mas revogar de
	// novo custa nada e cobre um banco criado com configuração antiga.
	await sql`revoke create on schema public from public`.execute(shard);
	await sql`revoke create on schema public from ${sql.id(APP_ROLE)}`.execute(shard);
	await sql`revoke all on database ${sql.id(await nomeDoBanco(shard))} from ${sql.id(APP_ROLE)}`.execute(
		shard,
	);
	await sql`grant connect, temporary on database ${sql.id(await nomeDoBanco(shard))} to ${sql.id(APP_ROLE)}`.execute(
		shard,
	);
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function nomeDoBanco(shard: Kysely<any>): Promise<string> {
	const { rows } = await sql<{ d: string }>`select current_database() as d`.execute(shard);
	const d = rows[0]?.d;
	if (!d) throw new Error("Não foi possível ler current_database().");
	return d;
}

/**
 * Dá à aplicação acesso de dado — e só de dado — a um schema de clínica.
 *
 * Chamado no provisionamento. `alter default privileges` cobre as tabelas que
 * as migrações futuras vão criar, senão cada nova tabela nasceria invisível
 * para a aplicação até alguém lembrar de conceder.
 */
export async function grantAppAccess(
	// biome-ignore lint/suspicious/noExplicitAny: DDL administrativo
	shard: Kysely<any>,
	schema: SchemaName | typeof TEMPLATE_SCHEMA,
): Promise<void> {
	if (schema !== TEMPLATE_SCHEMA) assertValidSchemaName(schema);

	await sql`grant usage on schema ${sql.id(schema)} to ${sql.id(APP_ROLE)}`.execute(shard);
	// `usage`, nunca `create`: a aplicação enxerga o schema e não pode criar nele.
	await sql`revoke create on schema ${sql.id(schema)} from ${sql.id(APP_ROLE)}`.execute(shard);

	await sql.raw(`grant ${DML} on all tables in schema "${schema}" to "${APP_ROLE}"`).execute(shard);
	await sql`grant usage, select on all sequences in schema ${sql.id(schema)} to ${sql.id(APP_ROLE)}`.execute(
		shard,
	);

	await sql
		.raw(`alter default privileges in schema "${schema}" grant ${DML} on tables to "${APP_ROLE}"`)
		.execute(shard);
	await sql`alter default privileges in schema ${sql.id(schema)} grant usage, select on sequences to ${sql.id(APP_ROLE)}`.execute(
		shard,
	);
}
