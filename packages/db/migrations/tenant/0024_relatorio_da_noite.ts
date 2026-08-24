import { type Kysely, sql } from "kysely";

/**
 * O que o gestor observou, guardado por noite.
 *
 * A fila a clínica já vê no Radar. Isto é a outra saída do gestor: o padrão que
 * ele notou nos números que ninguém pediu para ninguém olhar. Sem tabela, o
 * relatório existiria só no log do processo — e um relatório que só o
 * desenvolvedor lê não é um relatório.
 *
 * Uma linha por dia civil da clínica, com a rodada mais nova sobrescrevendo a
 * do dia. A varredura pode repetir na mesma noite depois de uma queda; duas
 * linhas para o mesmo dia fariam a tela escolher uma sem critério.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("night_reports")
		.addColumn("day", "date", (c) => c.primaryKey())
		.addColumn("body", "text", (c) => c.notNull())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("night_reports").execute();
}
