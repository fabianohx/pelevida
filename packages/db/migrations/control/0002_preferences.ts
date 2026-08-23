import { type Kysely, sql } from "kysely";

/**
 * A preferência de tela, por pessoa.
 *
 * Fica no banco de **controle**, não no da clínica, e o motivo é a pessoa: a
 * mesma recepcionista pode atender duas clínicas do mesmo grupo, e escolher as
 * colunas duas vezes seria trabalho repetido sem motivo. A preferência é dela,
 * não da clínica.
 *
 * `value` é `jsonb` sem esquema de propósito. Isto é layout de tela: colunas
 * escondidas, filtros marcados, ordem. Uma coluna por preferência viraria uma
 * migração a cada botão novo, e nenhuma delas é dado que alguém consulta.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("user_preferences")
		.addColumn("user_id", "uuid", (c) => c.notNull().references("users.id").onDelete("cascade"))
		.addColumn("key", "text", (c) => c.notNull())
		.addColumn("value", "jsonb", (c) => c.notNull())
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addPrimaryKeyConstraint("user_preferences_pk", ["user_id", "key"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("user_preferences").ifExists().execute();
}
