import { type Kysely, sql } from "kysely";

/**
 * A praça da clínica: cidade e UF.
 *
 * Existe para o seletor de clínica do trilho, que precisa distinguir duas
 * unidades com o mesmo nome — "Ludmilla Rabelo · Goiânia" e "Ludmilla Rabelo ·
 * Anápolis" são a mesma linha sem isto, e trocar de clínica no escuro é como
 * alguém lança uma venda na unidade errada.
 *
 * Aditiva e nula, e nula é o estado final: clínica que não preencheu mostra só
 * o nome. Não há terceiro release para restringir porque não há o que exigir.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.alterTable("tenants")
		.addColumn("city", "text")
		.addColumn("state", "char(2)")
		.execute();

	/**
	 * A UF é conferida pelo banco, como todo domínio fechado deste schema.
	 * `char(2)` sozinho aceita "xx" e "ZZ", e o sintoma é a praça errada no
	 * trilho de alguém — barato de evitar, chato de descobrir.
	 *
	 * Entra na **mesma** release sem violar a regra das três: a coluna nasceu
	 * agora e toda linha é nula, então não existe dado para restringir depois.
	 */
	await db.schema
		.alterTable("tenants")
		.addCheckConstraint(
			"tenants_uf_valida",
			sql`state is null or state in (
				'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
				'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
			)`,
		)
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("tenants").dropColumn("city").dropColumn("state").execute();
}
