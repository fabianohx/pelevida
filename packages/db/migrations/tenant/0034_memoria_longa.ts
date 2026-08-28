import { type Kysely, sql } from "kysely";

/**
 * O que a clínica lembra de uma cliente entre uma conversa e outra.
 *
 * A unidade da memória longa é o **resumo da conversa encerrada**, não a
 * mensagem solta. Três motivos, e o terceiro é o que decide:
 *
 * 1. Um vetor por conversa em vez de um por mensagem — busca mais barata e
 *    índice que não cresce com a tagarelice de ninguém.
 * 2. "Ela veio perguntar sobre limpeza de pele e ficou de confirmar sábado" é
 *    uma lembrança; "quero sim" não é.
 * 3. **É auditável.** A dona consegue ler o que o sistema lembra da cliente
 *    dela, em português, e discordar. Uma memória feita de fragmentos
 *    vetorizados só pode ser inspecionada por quem sabe escrever a consulta.
 *
 * Por isso `conversation_messages.embedding` sai daqui: ela foi criada em
 * `0030_conversa` para este uso, nunca foi lida nem escrita por código nenhum, e
 * uma coluna vetorial parada é um convite a duas memórias divergentes. Remover
 * agora custa nada; remover depois de alguém preenchê-la custaria uma decisão.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.alterTable("conversations")
		.addColumn("summary_embedding", sql`vector(1536)`)
		.execute();

	/**
	 * Índice parcial: só conversa encerrada e vetorizada é recuperável, e é o
	 * único conjunto que esta consulta percorre.
	 */
	await sql`
		create index conversations_memoria on conversations
		using hnsw (summary_embedding vector_cosine_ops)
	`.execute(db);

	await sql`drop index if exists cm_embedding`.execute(db);
	await db.schema.alterTable("conversation_messages").dropColumn("embedding").execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema
		.alterTable("conversation_messages")
		.addColumn("embedding", sql`vector(1536)`)
		.execute();
	await sql`
		create index cm_embedding on conversation_messages
		using hnsw (embedding vector_cosine_ops)
	`.execute(db);

	await sql`drop index if exists conversations_memoria`.execute(db);
	await db.schema.alterTable("conversations").dropColumn("summary_embedding").execute();
}
