import { type Kysely, sql } from "kysely";

/**
 * A restrição que fecha a janela de envio, uma release depois de a coluna
 * existir.
 *
 * As duas andam juntas: mensagem na fila sem hora de partida é mensagem que o
 * remetente não sabe quando pegar, e hora de partida sem fila é linha que nunca
 * vai ser pega.
 *
 * Separada de `0026` por causa da regra 8 — adiciona, preenche, restringe, em
 * três releases. Juntas, a restrição é avaliada contra as linhas que o código
 * antigo enfileirou sem `send_after`, e a migração falha no meio. Aconteceu na
 * primeira tentativa, contra o banco de desenvolvimento.
 *
 * `not valid` seguido de `validate` mantém a tabela livre para escrita durante
 * a checagem: `add constraint` sozinho pega `ACCESS EXCLUSIVE` e varre a tabela
 * inteira segurando a porta, e `messages` é a tabela que mais cresce aqui.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`
		alter table messages add constraint messages_fila_tem_partida
			check ((queued_at is null) = (send_after is null)) not valid
	`.execute(db);

	await sql`
		alter table messages validate constraint messages_fila_tem_partida
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`
		alter table messages drop constraint if exists messages_fila_tem_partida
	`.execute(db);
}
