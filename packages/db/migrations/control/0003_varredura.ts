import type { Kysely } from "kysely";

/**
 * Quando cada clínica foi varrida pela última vez.
 *
 * No catálogo e não no schema da clínica: é o agendador que precisa do dado, e
 * ele não pode abrir uma conexão por clínica só para descobrir quem já rodou.
 * Uma consulta ao controle responde pela frota inteira.
 *
 * Aditiva e nula. `null` é "nunca varrida", que é exatamente o estado de uma
 * clínica nova — e o agendador já trata isso como "está na vez".
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("tenants").addColumn("last_swept_at", "timestamptz").execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("tenants").dropColumn("last_swept_at").execute();
}
