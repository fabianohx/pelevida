import { type Kysely, sql } from "kysely";

/**
 * O papel do agente, e o único que é diferente.
 *
 * Até aqui todo agente da clínica era a mesma coisa: um prompt que soma ao
 * prompt-mestre e uma lista de capacidades. O de **atendimento** não é: ele
 * responde a quem escreveu primeiro, não passa pelas mesmas regras do motor
 * noturno e tem tela própria. Sem uma marca na linha, ele apareceria em
 * `/piloto/agentes` como um agente comum, editável em dois lugares e com
 * capacidades que ele não usa.
 *
 * **Um por clínica**, e o índice parcial é quem garante. Dois agentes de
 * atendimento no mesmo número seriam duas vozes respondendo a mesma cliente, e
 * a segunda voz nasceria de um clique repetido — não de uma decisão.
 *
 * Aditivo, com default e sem preencher nada: a regra 8 não pede o ciclo de três
 * releases. E não semeia linha nenhuma — a primeira nasce no primeiro uso da
 * tela, como a do gestor.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.alterTable("agents")
		.addColumn("role", "text", (c) => c.notNull().defaultTo("geral"))
		.execute();

	await sql`
		alter table agents add constraint agents_role_conhecido
		check (role in ('geral','atendimento'))
	`.execute(db);

	await sql`
		create unique index agents_um_atendimento on agents (role)
		where role = 'atendimento'
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop index if exists agents_um_atendimento`.execute(db);
	await sql`alter table agents drop constraint if exists agents_role_conhecido`.execute(db);
	await db.schema.alterTable("agents").dropColumn("role").execute();
}
