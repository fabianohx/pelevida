import { type Kysely, sql } from "kysely";

/**
 * A conversa, guardada.
 *
 * Até aqui o atendimento vivia no navegador: recarregou, começou de novo. Isso
 * bastava para um ensaio e não basta para nada além dele — uma conversa de
 * WhatsApp para e recomeça semanas depois, e um agente que esquece pergunta duas
 * vezes a mesma coisa.
 *
 * Três decisões que parecem detalhe e não são:
 *
 * **`origin` separa ensaio de verdade.** A dona digitando fingindo ser cliente
 * produz texto igualzinho ao de uma cliente de verdade, e sem essa coluna o
 * ensaio envenenaria a memória de longo prazo e o relatório de custo. Não dá
 * para distinguir depois: as duas conversas têm a mesma cara.
 *
 * **`summary_through` é o que impede buraco.** O resumo cobre até um ordinal; a
 * janela literal começa no seguinte. Sem guardar até onde ele cobre, resumir de
 * novo pularia mensagens ou repetiria — e conversa levemente errada é o defeito
 * que ninguém reporta porque ninguém percebe.
 *
 * **A conversa some com a cliente.** `on delete cascade`, e o caminho de
 * anonimização da LGPD apaga junto: conversa **não é prontuário**, não está sob
 * a guarda de 20 anos do CFM, e anonimizar a ficha deixando o que ela escreveu é
 * fingir que apagou.
 *
 * ---
 *
 * **Duas coisas escritas aqui foram revogadas depois, e ficam registradas para
 * quem ler isto em ordem:**
 *
 * - O `check` que proibia conversa de ensaio ter cliente saiu em `0033`. Ele
 *   impedia a única forma de ensaiar a memória de longo prazo: para ver se o
 *   agente lembra da cliente de março, é preciso conversar como ela. A proteção
 *   trocou de lugar — só conversa **encerrada** entra na memória longa, e
 *   encerrar é um clique.
 * - A coluna `conversation_messages.embedding` e seu índice saíram em `0034`.
 *   A unidade da memória longa passou a ser o **resumo da conversa encerrada**,
 *   não a mensagem solta: um vetor por conversa em vez de um por mensagem, e
 *   uma memória que a dona consegue ler em português e corrigir.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("conversations")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/**
		 * Nulo é legítimo e frequente: número que não está no cadastro, e o
		 * ensaio, que não tem cliente nenhuma do outro lado.
		 */
		.addColumn("client_id", "uuid", (c) => c.references("clients.id").onDelete("cascade"))
		/** Normalizado com `toE164BR`, como toda coluna de telefone aqui. */
		.addColumn("phone_e164", "text")
		.addColumn("channel", "text", (c) => c.notNull())
		.addColumn("origin", "text", (c) => c.notNull())
		.addColumn("started_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("last_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/** O que saiu da janela literal. Vazio é o normal no começo. */
		.addColumn("summary", "text", (c) => c.notNull().defaultTo(""))
		.addColumn("summary_through", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("created_by", "uuid")
		.addCheckConstraint(
			"conversations_canal_conhecido",
			sql`channel in ('ensaio','whatsapp_cloud','whatsapp_qr')`,
		)
		.addCheckConstraint("conversations_origem_conhecida", sql`origin in ('ensaio','real')`)
		/**
		 * Ensaio não tem cliente. A restrição está aqui e não só no código
		 * porque é o que impede uma conversa de teste de encostar na ficha de
		 * alguém — e daí virar memória de longo prazo daquela pessoa.
		 */
		.addCheckConstraint(
			"conversations_ensaio_sem_cliente",
			sql`origin <> 'ensaio' or client_id is null`,
		)
		.execute();

	await db.schema
		.createIndex("conversations_cliente")
		.on("conversations")
		.columns(["client_id", "last_at desc"])
		.execute();

	await db.schema
		.createIndex("conversations_origem")
		.on("conversations")
		.columns(["origin", "last_at desc"])
		.execute();

	await db.schema
		.createTable("conversation_messages")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("conversation_id", "uuid", (c) =>
			c.notNull().references("conversations.id").onDelete("cascade"),
		)
		/** A partir de 1. É por ele que a janela e o resumo se encontram. */
		.addColumn("ordinal", "integer", (c) => c.notNull())
		.addColumn("role", "text", (c) => c.notNull())
		.addColumn("body", "text", (c) => c.notNull())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/**
		 * Preenchido pelo worker, nunca no request: vetorizar é rede, e a cliente
		 * está esperando resposta. Nulo quer dizer "ainda não indexada", e a
		 * recuperação simplesmente não a encontra até lá.
		 */
		.addColumn("embedding", sql`vector(1536)`)
		.addUniqueConstraint("cm_conversa_ordinal", ["conversation_id", "ordinal"])
		.addCheckConstraint("cm_papel_conhecido", sql`role in ('cliente','agente','humano')`)
		.execute();

	await sql`
		create index cm_embedding on conversation_messages
		using hnsw (embedding vector_cosine_ops)
	`.execute(db);

	/** A leitura mais quente: a conversa inteira, em ordem. */
	await db.schema
		.createIndex("cm_conversa")
		.on("conversation_messages")
		.columns(["conversation_id", "ordinal"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("conversation_messages").ifExists().execute();
	await db.schema.dropTable("conversations").ifExists().execute();
}
