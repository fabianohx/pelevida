import { type Kysely, sql } from "kysely";

/**
 * Pedidos de titular e a marca de anonimização.
 *
 * A LGPD dá quatro direitos operacionais: acesso, correção, exclusão e
 * portabilidade. Eles viram **endpoint**, não procedimento manual — um direito
 * que depende de alguém lembrar de rodar um SQL não é um direito atendido, é
 * um favor.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	/**
	 * Marca a cliente cujo identificador foi apagado mas cujo prontuário segue
	 * guardado. Sem esta coluna, a linha vira um cadastro estranho sem nome, e
	 * alguém "conserta" preenchendo de novo.
	 */
	await db.schema.alterTable("clients").addColumn("anonymized_at", "timestamptz").execute();
	await db.schema.alterTable("clients").addColumn("anonymization_protocol", "text").execute();

	await db.schema
		.createTable("data_subject_requests")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/** `set null` porque o pedido de exclusão sobrevive à cliente apagada. */
		.addColumn("client_id", "uuid", (c) => c.references("clients.id").onDelete("set null"))
		.addColumn("protocol", "text", (c) => c.notNull().unique())
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("status", "text", (c) => c.notNull().defaultTo("open"))
		.addColumn("requested_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("completed_at", "timestamptz")
		/** O que a clínica lê. Em português, sem jargão. */
		.addColumn("outcome", "text")
		/** O pacote de acesso e portabilidade, gerado na hora do atendimento. */
		.addColumn("payload", "jsonb")
		.addCheckConstraint(
			"dsr_kind_known",
			sql`kind in ('access','correction','deletion','portability')`,
		)
		.addCheckConstraint("dsr_status_known", sql`status in ('open','done','refused')`)
		.execute();

	await db.schema
		.createIndex("dsr_status")
		.on("data_subject_requests")
		.columns(["status", "requested_at"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("data_subject_requests").ifExists().execute();
	await db.schema.alterTable("clients").dropColumn("anonymization_protocol").execute();
	await db.schema.alterTable("clients").dropColumn("anonymized_at").execute();
}
