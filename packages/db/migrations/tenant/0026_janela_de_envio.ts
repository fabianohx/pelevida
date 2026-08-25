import { type Kysely, sql } from "kysely";

/**
 * Quando a mensagem pode sair — e, até lá, dá para desfazer.
 *
 * `queued_at` sozinho dizia "está na fila" e nada mais. Quem consome a fila
 * mandaria na hora, e duas coisas quebravam:
 *
 * 1. **Não havia volta.** "Enviar" é irreversível: a mensagem chega no WhatsApp
 *    de uma pessoa. Ação irreversível sem janela de arrependimento é o que
 *    produz a ligação que começa com "cliquei sem querer".
 * 2. **O silêncio da noite era furado pelo clique.** O guarda-corpo julga o
 *    horário na varredura, às três da manhã; a aprovação acontece quando a
 *    recepcionista abre a tela, que pode ser onze da noite.
 *
 * `send_after` resolve as duas: o remetente só pega o que já passou da hora, e
 * até lá a linha pode voltar para o Radar. A hora é calculada na **aprovação**,
 * por `quandoSai`, e é a mesma que a tela mostra para a pessoa.
 *
 * **Esta é a release do "adiciona e preenche".** A restrição que exige as duas
 * colunas juntas entra em `0027`, depois — regra 8. Tentar as duas de uma vez
 * falhou contra o banco de desenvolvimento na primeira tentativa, com linhas
 * enfileiradas antes de a coluna existir: exatamente o que o ciclo evita.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("messages").addColumn("send_after", "timestamptz").execute();

	/**
	 * O que já estava na fila podia sair no instante em que entrou — foi assim
	 * que a fila funcionava. `queued_at` é a resposta certa, e não `now()`: usar
	 * o relógio da migração daria trinta segundos de espera a uma mensagem
	 * aprovada semana passada.
	 */
	await sql`
		update messages set send_after = queued_at
		where queued_at is not null and send_after is null
	`.execute(db);

	/**
	 * O índice do remetente: o que está na fila, ainda não saiu, e já pode.
	 * Parcial porque a tabela cresce para sempre e a fila é sempre curta.
	 */
	await sql`
		create index messages_para_enviar on messages (send_after)
		where queued_at is not null and sent_at is null
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop index if exists messages_para_enviar`.execute(db);
	await db.schema.alterTable("messages").dropColumn("send_after").execute();
}
