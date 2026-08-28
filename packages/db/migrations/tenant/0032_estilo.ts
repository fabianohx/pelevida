import { type Kysely, sql } from "kysely";

/**
 * O jeito de falar da clínica, em exemplos.
 *
 * Descrição de tom não é tom. "Sou cordial e objetiva" produz um robô cordial e
 * objetivo, que não é a atendente de ninguém. O que carrega o jeito de falar é o
 * par pergunta/resposta de uma conversa que aconteceu — e sobretudo os pares em
 * que ela **diz não**, que é o que nenhum prompt consegue descrever.
 *
 * Três decisões que parecem detalhe e não são:
 *
 * **`subject_class` não admite `sensivel`.** Não é que a gente não vá gravar: é
 * que o banco não deixa. A regra 9 diz que nada vira recuperável sem passar pela
 * classificação, e um par que fale de assunto sensível é descartado na leitura
 * do arquivo. O `check` é a segunda tranca, para o dia em que um caminho novo
 * esquecer a primeira.
 *
 * **`pinned` é o que fica no cache.** Exemplo recuperado por similaridade muda a
 * cada mensagem e invalidaria o prefixo do prompt; os fixos ficam acima da linha
 * e são servidos baratos. É uma coluna de custo disfarçada de preferência.
 *
 * **O texto aqui já está anonimizado.** O arquivo cru nunca chega ao banco nem
 * ao disco — ele é lido em memória, vira par e morre com o request.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("style_examples")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("ask", "text", (c) => c.notNull())
		.addColumn("reply", "text", (c) => c.notNull())
		.addColumn("subject_class", "text", (c) => c.notNull())
		/** Entra aprovado; a clínica desmarca o que não a representa. */
		.addColumn("approved", "boolean", (c) => c.notNull().defaultTo(true))
		.addColumn("pinned", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("source", "text", (c) => c.notNull())
		/** Preenchido pelo worker do acervo, nunca no request. */
		.addColumn("embedding", sql`vector(1536)`)
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"se_classe_conhecida",
			sql`subject_class in ('travado','seguro','desconhecido')`,
		)
		.addCheckConstraint("se_origem_conhecida", sql`source in ('import','manual')`)
		.execute();

	await sql`
		create index se_embedding on style_examples
		using hnsw (embedding vector_cosine_ops)
	`.execute(db);

	/** A leitura do prompt: os aprovados, os fixos primeiro. */
	await db.schema
		.createIndex("se_aprovados")
		.on("style_examples")
		.columns(["approved", "pinned"])
		.execute();

	/**
	 * O guia destilado dos exemplos, editável pela clínica.
	 *
	 * Mora no agente e não numa tabela própria porque é uma linha de texto por
	 * clínica, e o agente de atendimento é um só. O modelo aprende pelos
	 * exemplos; o guia é o que a dona consegue ler e corrigir.
	 */
	await db.schema
		.alterTable("agents")
		.addColumn("style_guide", "text", (c) => c.notNull().defaultTo(""))
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`alter table agents drop column if exists style_guide`.execute(db);
	await db.schema.dropTable("style_examples").ifExists().execute();
}
