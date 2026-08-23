import { type Kysely, sql } from "kysely";

/**
 * Que modelo produziu cada vetor.
 *
 * Sem esta coluna, trocar de modelo de embedding é reprocessar o acervo inteiro
 * às cegas — não há como saber o que já está no formato novo, e uma
 * reindexação interrompida no meio deixa metade do acervo comparando vetores de
 * dois modelos diferentes. A comparação **não falha**: ela devolve resultado
 * ruim, que é pior.
 *
 * Aditiva e nula: trecho já indexado continua válido. `null` significa "de
 * antes de a coluna existir", e é justamente o que precisa ser reprocessado.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("knowledge_chunks").addColumn("embedding_model", "text").execute();

	/**
	 * O índice serve a uma consulta só, e é a que importa: "o que ainda não está
	 * no modelo de hoje". Parcial porque trecho sem vetor não é reprocessável —
	 * é ingestão pendente, outro problema.
	 */
	await sql`
		create index kc_modelo on knowledge_chunks (embedding_model)
		where embedding is not null
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop index if exists kc_modelo`.execute(db);
	await db.schema.alterTable("knowledge_chunks").dropColumn("embedding_model").execute();
}
