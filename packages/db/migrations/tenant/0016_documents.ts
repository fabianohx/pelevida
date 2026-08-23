import { type Kysely, sql } from "kysely";

/**
 * Documentos e aceite eletrônico.
 *
 * `rendered_body` guarda o **texto final**, não uma referência ao modelo.
 * Guardar a referência faria uma cliente que assinou o termo de março ver o
 * texto de setembro quando abrisse o documento — e é exatamente o documento
 * assinado que precisa não mudar.
 *
 * A cadeia de hash é por schema, que é por clínica por construção. Cada
 * documento carrega o hash do anterior, então alterar um documento antigo
 * quebra a conferência de todos os que vieram depois — e alterar todos exigiria
 * reescrever a tabela inteira sem ninguém notar.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("document_templates")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("title", "text", (c) => c.notNull())
		/** Markdown com `{{marcadores}}`. */
		.addColumn("body_md", "text", (c) => c.notNull())
		/**
		 * Sobe a cada edição. O documento assinado guarda a versão que assinou,
		 * para "qual texto ela viu" ter resposta anos depois.
		 */
		.addColumn("version", "integer", (c) => c.notNull().defaultTo(1))
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"document_templates_kind_known",
			sql`kind in ('consent','contract','treatment_plan')`,
		)
		.execute();

	await db.schema
		.createTable("signed_documents")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("template_id", "uuid", (c) => c.notNull().references("document_templates.id"))
		.addColumn("template_version", "integer", (c) => c.notNull())
		/** Congelado na assinatura. Nunca uma referência ao modelo. */
		.addColumn("rendered_body", "text", (c) => c.notNull())
		.addColumn("signature_png", "bytea", (c) => c.notNull())
		// ── a trilha de evidência (MP 2.200-2, art. 10 §2º) ──
		.addColumn("signed_at", "timestamptz", (c) => c.notNull())
		.addColumn("signer_ip", sql`inet`, (c) => c.notNull())
		.addColumn("signer_user_agent", "text", (c) => c.notNull())
		.addColumn("identity_method", "text", (c) => c.notNull())
		.addColumn("identity_proof", "jsonb")
		/** `sha256(rendered_body || signature_png)`. */
		.addColumn("content_hash", "bytea", (c) => c.notNull())
		/** O `chain_hash` do documento anterior. Nulo só no primeiro. */
		.addColumn("chain_prev_hash", "bytea")
		/** `sha256(content_hash || chain_prev_hash)`. */
		.addColumn("chain_hash", "bytea", (c) => c.notNull().unique())
		/**
		 * A posição na cadeia. Sequencial e único: sem ordem explícita, dois
		 * documentos com o mesmo `signed_at` deixariam a cadeia ambígua, e
		 * cadeia ambígua não confere.
		 */
		.addColumn("chain_seq", "bigserial", (c) => c.notNull().unique())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"signed_documents_identity_known",
			sql`identity_method in ('in_person','sms_otp','email_link')`,
		)
		.execute();

	await db.schema
		.createIndex("signed_documents_cliente")
		.on("signed_documents")
		.columns(["client_id", "signed_at desc"])
		.execute();

	/**
	 * Somente inserção, pelo mesmo motivo do prontuário.
	 *
	 * A cadeia de hash detecta alteração feita por fora; o gatilho impede a
	 * alteração feita por dentro. As duas coisas são necessárias — a cadeia
	 * prova depois, o gatilho evita antes.
	 */
	await sql`
		create or replace function signed_documents_somente_insercao() returns trigger as $$
		begin
			raise exception
				'signed_documents é somente inserção: % não é permitido. Documento assinado não se edita.',
				tg_op;
		end;
		$$ language plpgsql
	`.execute(db);

	await sql`
		create trigger signed_documents_imutavel
		before update or delete or truncate on signed_documents
		for each statement execute function signed_documents_somente_insercao()
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop trigger if exists signed_documents_imutavel on signed_documents`.execute(db);
	await db.schema.dropTable("signed_documents").ifExists().execute();
	await sql`drop function if exists signed_documents_somente_insercao()`.execute(db);
	await db.schema.dropTable("document_templates").ifExists().execute();
}
