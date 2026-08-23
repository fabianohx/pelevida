import { type Kysely, sql } from "kysely";

/**
 * O log de auditoria: quem mudou o quê, quando.
 *
 * Primitivo, e cedo de propósito. A Task 12 (LGPD) precisa dele para responder
 * pedido de titular, a Task 27 precisa para a cadeia de evidências da
 * assinatura, e a Task 12g precisa para registrar chamada de ferramenta de
 * agente. Três donos diferentes, uma tabela — e ela é **somente inserção**.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("audit_log")
		.addColumn("id", "bigserial", (c) => c.primaryKey())
		.addColumn("at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/** `users.id` do plano de controle. Nulo quando foi o sistema. */
		.addColumn("actor_user_id", "uuid")
		.addColumn("action", "text", (c) => c.notNull())
		.addColumn("entity", "text", (c) => c.notNull())
		.addColumn("entity_id", "text")
		/**
		 * O antes e o depois, já sem dado sensível — quem escreve é quem sabe o
		 * que pode ser guardado. A tabela não tenta adivinhar.
		 */
		.addColumn("detail", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
		.execute();

	await db.schema
		.createIndex("audit_log_entity")
		.on("audit_log")
		.columns(["entity", "entity_id", "at"])
		.execute();

	await db.schema.createIndex("audit_log_at").on("audit_log").columns(["at"]).execute();

	/**
	 * Somente inserção, garantido pelo banco.
	 *
	 * Uma regra de aplicação seria suficiente até o dia em que não fosse — e
	 * log de auditoria que pode ser editado não serve para nada num processo.
	 */
	await sql`
		create or replace function audit_log_somente_insercao() returns trigger as $$
		begin
			raise exception 'audit_log é somente inserção: % não é permitido', tg_op;
		end;
		$$ language plpgsql
	`.execute(db);

	await sql`
		create trigger audit_log_imutavel
		before update or delete or truncate on audit_log
		for each statement execute function audit_log_somente_insercao()
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop trigger if exists audit_log_imutavel on audit_log`.execute(db);
	await db.schema.dropTable("audit_log").ifExists().execute();
	await sql`drop function if exists audit_log_somente_insercao()`.execute(db);
}
