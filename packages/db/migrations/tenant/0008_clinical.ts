import { type Kysely, sql } from "kysely";

/**
 * O prontuário.
 *
 * A obrigação é de vinte anos (CFM Res. 1.821/2007) e a única forma de
 * atravessar vinte anos é **nunca atualizar uma linha**. Correção cria linha
 * nova apontando para a antiga por `supersedes`; o que um auditor procura não
 * é o texto certo, é a prova de que o texto errado não sumiu.
 *
 * O direito ao apagamento da LGPD não alcança estas linhas: guarda por
 * obrigação legal é exceção prevista, e a exceção é justamente esta.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("clinical_records")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		/** Nulo é legítimo: anotação de acompanhamento não nasce de um atendimento. */
		.addColumn("attendance_id", "uuid", (c) => c.references("attendances.id"))
		.addColumn("author_id", "uuid", (c) => c.notNull().references("professionals.id"))
		/** Qual modelo estruturou o corpo. Guardado para o corpo continuar legível daqui a vinte anos. */
		.addColumn("template", "text", (c) => c.notNull())
		.addColumn("body", "jsonb", (c) => c.notNull())
		/**
		 * SHA-256 da forma canônica do corpo. Não é assinatura — não prova
		 * autoria. Prova que a linha lida é a linha escrita, que é o que
		 * detecta alteração feita por fora da aplicação.
		 */
		.addColumn("content_hash", "bytea", (c) => c.notNull())
		.addColumn("supersedes", "uuid", (c) => c.references("clinical_records.id"))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	/**
	 * Uma linha só pode ser corrigida uma vez.
	 *
	 * Sem isto a cadeia bifurca, e "a versão atual" passa a ser uma pergunta
	 * sem resposta — exatamente a pergunta que o prontuário existe para
	 * responder.
	 */
	await sql`
		create unique index clinical_records_uma_correcao
		on clinical_records (supersedes) where supersedes is not null
	`.execute(db);

	await db.schema
		.createIndex("clinical_records_cliente")
		.on("clinical_records")
		.columns(["client_id", "created_at desc"])
		.execute();

	/**
	 * Fotos e documentos anexados. Só a referência mora aqui — o arquivo vive
	 * no armazenamento de objetos, com prefixo por clínica.
	 */
	await db.schema
		.createTable("clinical_attachments")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("record_id", "uuid", (c) => c.notNull().references("clinical_records.id"))
		.addColumn("object_key", "text", (c) => c.notNull().unique())
		/**
		 * `antes` | `depois` | `documento`. Guardado como coluna e não só
		 * deduzido da chave porque é o guarda-corpo que lê isto para recusar
		 * foto de antes e depois em mensagem promocional.
		 */
		.addColumn("kind", "text", (c) => c.notNull().defaultTo("documento"))
		.addColumn("mime", "text", (c) => c.notNull())
		.addColumn("bytes", "bigint", (c) => c.notNull())
		/** SHA-256 do arquivo, para provar que a foto de hoje é a de então. */
		.addColumn("content_hash", "bytea", (c) => c.notNull())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("clinical_attachments_registro")
		.on("clinical_attachments")
		.column("record_id")
		.execute();

	/**
	 * A imutabilidade, no banco.
	 *
	 * Regra de aplicação basta até o dia em que não basta — e prontuário que
	 * pode ser editado não vale nada num processo. O anexo entra junto: apagar
	 * a foto de um registro é editar o registro.
	 */
	await sql`
		create or replace function clinical_somente_insercao() returns trigger as $$
		begin
			raise exception
				'% é somente inserção: % não é permitido. Correção cria linha nova com supersedes.',
				tg_table_name, tg_op;
		end;
		$$ language plpgsql
	`.execute(db);

	for (const t of ["clinical_records", "clinical_attachments"]) {
		await sql`
			create trigger ${sql.id(`${t}_imutavel`)}
			before update or delete or truncate on ${sql.id(t)}
			for each statement execute function clinical_somente_insercao()
		`.execute(db);
	}
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	for (const t of ["clinical_attachments", "clinical_records"]) {
		await sql`drop trigger if exists ${sql.id(`${t}_imutavel`)} on ${sql.id(t)}`.execute(db);
		await db.schema.dropTable(t).ifExists().execute();
	}
	await sql`drop function if exists clinical_somente_insercao()`.execute(db);
}
