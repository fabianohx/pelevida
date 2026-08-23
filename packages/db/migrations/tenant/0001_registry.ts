import { type Kysely, sql } from "kysely";

/**
 * Baseline do schema de uma clínica: os cadastros.
 *
 * **Nenhuma tabela aqui tem `clinic_id`.** O schema *é* a clínica. Uma coluna
 * de tenant seria um segundo mecanismo de isolamento discordando do primeiro,
 * e é sempre o segundo que alguém esquece no `where`.
 *
 * As tabelas de agenda, atendimento, venda, estoque, financeiro e motor entram
 * nas Tasks 13 em diante, cada uma com sua migração. O fan-out da Task 9 aplica
 * primeiro no `clinic_template` e depois em cada clínica.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("clients")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("phone_e164", "text") // normalizado na escrita
		.addColumn("cpf", "text", (c) => c.unique())
		.addColumn("birth_date", "date")
		// LGPD
		.addColumn("consent_contact", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("consent_at", "timestamptz")
		/**
		 * Honrado para sempre e nunca limpo. Não há caminho no produto que
		 * volte isto para null — quem pediu para sair, saiu.
		 */
		.addColumn("opted_out_at", "timestamptz")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema.createIndex("clients_phone").on("clients").columns(["phone_e164"]).execute();

	await db.schema
		.createTable("professionals")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/**
		 * `users.id` do plano de controle, e **de propósito não é chave
		 * estrangeira**: `users` vive em outro banco. A referência é mantida em
		 * código e linha órfã é tolerada — o registro de um profissional tem que
		 * sobreviver ao login dele ser apagado. É um custo real da divisão, aceito.
		 */
		.addColumn("user_id", "uuid")
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("council", "text") // CRM, CRO, CRBM, COREN — null para não regulamentado
		.addColumn("council_no", "text")
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		.execute();

	await db.schema
		.createTable("services")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		// Voltado para a cliente: acentuado, sem jargão interno.
		.addColumn("display_name", "text")
		.addColumn("duration_minutes", "integer", (c) => c.notNull())
		.addColumn("price_cents", "bigint", (c) => c.notNull())
		.addColumn("category", "text")
		// ── entrada do motor ──
		.addColumn("return_interval_days", "integer") // null = não tem ciclo de retorno
		.addColumn("interval_source", "text", (c) => c.notNull().defaultTo("clinic"))
		.addColumn("privacy_class", "text", (c) => c.notNull().defaultTo("public"))
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		.addCheckConstraint(
			"services_interval_source_known",
			sql`interval_source in ('clinical','market','clinic')`,
		)
		/**
		 * `sensitive` é o que impede o tratamento de virar assunto de mensagem.
		 * Restrição no banco porque um valor digitado errado aqui não daria erro
		 * — só faria o filtro de privacidade deixar passar.
		 */
		.addCheckConstraint(
			"services_privacy_class_known",
			sql`privacy_class in ('public','sensitive')`,
		)
		.execute();

	await db.schema
		.createTable("products")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("sku", "text")
		.addColumn("price_cents", "bigint", (c) => c.notNull())
		.addColumn("track_lots", "boolean", (c) => c.notNull().defaultTo(false))
		.execute();

	await db.schema
		.createTable("suppliers")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("cnpj", "text")
		.addColumn("contact", "jsonb")
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	for (const tabela of ["suppliers", "products", "services", "professionals", "clients"]) {
		await db.schema.dropTable(tabela).ifExists().execute();
	}
}
