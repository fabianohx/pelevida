import { type Kysely, sql } from "kysely";

/**
 * Ensaiar **com** uma cliente, e decidir quando aquilo vira memória.
 *
 * `0030_conversa` proibia conversa de ensaio ter cliente. A intenção era boa —
 * impedir que a dona, digitando fingindo ser cliente, envenenasse a memória de
 * longo prazo de alguém. Mas ela também impedia a única forma de ensaiar a
 * memória de longo prazo: para ver se o agente lembra da cliente de março, é
 * preciso conversar como aquela cliente.
 *
 * A proibição sai e a proteção troca de lugar: **só conversa encerrada entra na
 * memória de longo prazo**. Encerrar é um clique, e um clique é uma decisão.
 * Enquanto a conversa está aberta, ela existe só para si mesma — o que também
 * conserta um caso que a regra antiga não cobria: uma conversa real, em
 * andamento, com metade do assunto ainda por vir, sendo recuperada como se
 * fosse história resolvida.
 *
 * `closed_at` nulo é o estado normal de quem está falando agora.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`
		alter table conversations drop constraint if exists conversations_ensaio_sem_cliente
	`.execute(db);

	await db.schema.alterTable("conversations").addColumn("closed_at", "timestamptz").execute();

	/**
	 * A leitura da memória de longo prazo: as conversas encerradas daquela
	 * cliente, da mais recente para a mais antiga. Índice parcial porque conversa
	 * aberta nunca é lida por esse caminho.
	 */
	await sql`
		create index conversations_encerradas on conversations (client_id, closed_at desc)
		where closed_at is not null
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop index if exists conversations_encerradas`.execute(db);
	await db.schema.alterTable("conversations").dropColumn("closed_at").execute();
	await sql`
		alter table conversations add constraint conversations_ensaio_sem_cliente
		check (origin <> 'ensaio' or client_id is null)
	`.execute(db);
}
