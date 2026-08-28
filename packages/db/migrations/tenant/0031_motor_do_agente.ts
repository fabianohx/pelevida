import { type Kysely, sql } from "kysely";

/**
 * Um agente pode custar mais que os outros.
 *
 * Até aqui o motor de chat era **por clínica**: uma linha em `llm_engines`,
 * apontada por `tenants.llm_engine_id`, valendo para tudo que a clínica roda. Ela
 * bastava enquanto todo agente fazia a mesma coisa — ler uma fila e escrever um
 * lembrete.
 *
 * O atendimento não faz a mesma coisa. Ele conversa com a cliente, em português,
 * com nuance, e é onde a diferença entre um modelo barato e um bom aparece na
 * primeira frase. O motor passa a ser resolvido em três degraus: **do agente**,
 * senão **da clínica**, senão o padrão da frota.
 *
 * Sem chave estrangeira, e não é descuido: `llm_engines` mora no banco de
 * **controle** e `agents` no schema da clínica, que pode estar noutro host. O id
 * é texto legível (`anthropic-sonnet`) exatamente para que uma linha órfã seja
 * óbvia num log em vez de ser um uuid que ninguém reconhece.
 *
 * Aditivo e nulo: nenhuma linha existente precisa ser preenchida, e nulo já quer
 * dizer "usa o da clínica". A regra 8 não pede o ciclo de três releases.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("agents").addColumn("llm_engine_id", "text").execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`alter table agents drop column if exists llm_engine_id`.execute(db);
}
