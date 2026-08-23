import { type Kysely, sql } from "kysely";

/**
 * O acervo: o que a clínica indexa para os agentes usarem de referência.
 *
 * Duas camadas. `agent_id is null` é a **camada global**, herdada por todo
 * agente. `agent_id` preenchido é a camada privada de um agente, que **soma**
 * à global em vez de substituí-la.
 *
 * Estados: `pending → fetching → classified → indexed`, com `quarantined`
 * terminal. Não existe caminho de `fetching` direto para `indexed` — a
 * classificação de privacidade não pode ser pulada, e a restrição no banco diz
 * isso junto com o código.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	/**
	 * `schema public` é obrigatório aqui.
	 *
	 * A migração roda com `search_path` apontando para o schema da clínica, e
	 * sem o `schema public` explícito a extensão seria instalada **dentro**
	 * dela. A segunda clínica do mesmo shard então encontraria o `if not
	 * exists` satisfeito, pularia a criação, e falharia com `type "vector" does
	 * not exist` — porque o tipo estaria no schema da primeira.
	 */
	await sql`create extension if not exists vector schema public`.execute(db);

	await sql`create type knowledge_kind as enum ('prompt','link','document')`.execute(db);
	await sql`
		create type ingest_state as enum
			('pending','fetching','classified','indexed','quarantined','failed')
	`.execute(db);
	await sql`create type privacy_class as enum ('public','sensitive','unclassified')`.execute(db);

	await db.schema
		.createTable("knowledge_sources")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/**
		 * Null = camada global, herdada por todo agente. A referência para
		 * `agents` entra na Task 12g; aqui a coluna já existe para que a
		 * ingestão não precise de migração depois.
		 */
		.addColumn("agent_id", "uuid")
		.addColumn("kind", sql`knowledge_kind`, (c) => c.notNull())
		.addColumn("title", "text", (c) => c.notNull())
		/** link: a URL. document: a chave no object storage. prompt: nulo. */
		.addColumn("locator", "text")
		/** prompt: o texto. Os outros: nulo — o corpo mora nos trechos. */
		.addColumn("body", "text")
		.addColumn("state", sql`ingest_state`, (c) => c.notNull().defaultTo("pending"))
		.addColumn("privacy", sql`privacy_class`, (c) => c.notNull().defaultTo("unclassified"))
		/** Por que foi para a quarentena, em palavras que a clínica resolve. */
		.addColumn("state_detail", "text")
		.addColumn("bytes", "bigint")
		.addColumn("created_by", "uuid")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("indexed_at", "timestamptz")
		/**
		 * `indexed` exige classificação: nada entra em recuperação como
		 * `unclassified`. A regra está no código e aqui, porque a do código pode
		 * ser esquecida num caminho novo.
		 */
		.addCheckConstraint(
			"ks_indexed_exige_classificacao",
			sql`state <> 'indexed' or privacy <> 'unclassified'`,
		)
		.addCheckConstraint(
			"ks_quarentena_tem_motivo",
			sql`state <> 'quarantined' or state_detail is not null`,
		)
		.execute();

	await db.schema
		.createIndex("ks_agente_estado")
		.on("knowledge_sources")
		.columns(["agent_id", "state"])
		.execute();

	await db.schema
		.createTable("knowledge_chunks")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("source_id", "uuid", (c) =>
			c.notNull().references("knowledge_sources.id").onDelete("cascade"),
		)
		.addColumn("ordinal", "integer", (c) => c.notNull())
		.addColumn("body", "text", (c) => c.notNull())
		/**
		 * Desnormalizado da fonte **de propósito**.
		 *
		 * A recuperação é o caminho mais quente e é onde o erro é invisível.
		 * Fazer da segurança uma propriedade da linha que está sendo
		 * selecionada, em vez de uma linha com que ela faz join, é o que impede
		 * um join esquecido de vazar.
		 */
		.addColumn("privacy", sql`privacy_class`, (c) => c.notNull())
		.addColumn("embedding", sql`vector(1536)`)
		.addUniqueConstraint("kc_fonte_ordinal", ["source_id", "ordinal"])
		.execute();

	await sql`
		create index kc_embedding on knowledge_chunks
		using hnsw (embedding vector_cosine_ops)
	`.execute(db);

	await db.schema
		.createIndex("kc_privacidade")
		.on("knowledge_chunks")
		.columns(["privacy"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("knowledge_chunks").ifExists().execute();
	await db.schema.dropTable("knowledge_sources").ifExists().execute();
	await sql`drop type if exists privacy_class`.execute(db);
	await sql`drop type if exists ingest_state`.execute(db);
	await sql`drop type if exists knowledge_kind`.execute(db);
}
