import { type Kysely, sql } from "kysely";

/**
 * A pergunta frequente, com a resposta que a clínica quer que seja dada.
 *
 * O acervo já tinha três espécies — `prompt`, `link`, `document` — e todas
 * partem do mesmo lugar: um texto grande que alguém escreveu para pessoas, que o
 * worker corta em trechos e indexa. Funciona para protocolo e tabela de preço, e
 * é o caminho errado para "que horas vocês abrem".
 *
 * O que faltava era o caso mais comum e mais barato de acertar: a dona sabe a
 * resposta, ela cabe numa linha, e ela não está em documento nenhum. A primeira
 * noite de ensaio mostrou o custo disso — com o acervo vazio, o agente escalava
 * **toda** pergunta de horário e endereço, ou pior, recitava um exemplo de
 * estilo como se fosse fato.
 *
 * **É espécie no enum, não tabela nova.** Uma tabela própria precisaria de
 * classificação de privacidade própria (regra 9), de vetor próprio, de
 * recuperação própria e de um segundo lugar onde o filtro de termo sensível
 * poderia divergir do primeiro. A pergunta frequente é acervo: ela responde a
 * pergunta de uma cliente com o que a clínica escreveu. Entrando pelo enum, ela
 * herda os quatro de graça.
 *
 * O texto indexado guarda a **pergunta junto da resposta**, e não só a resposta.
 * A busca é por semelhança com o que a cliente escreveu, e quem se parece com
 * "vocês abrem sábado?" é a pergunta — não "das 9h às 14h".
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	/**
	 * `add value` não pode ser usado na mesma transação que o cria, e por isso
	 * esta migração **só** acrescenta o valor. Quem escreve a primeira linha de
	 * `faq` é a tela, depois, noutra transação — que é a mesma regra que já vale
	 * para migração não semear dado.
	 */
	await sql`alter type knowledge_kind add value if not exists 'faq'`.execute(db);
}

/**
 * Postgres não remove valor de enum, e não há como fingir que remove.
 *
 * Voltar exigiria recriar o tipo, o que trava toda coluna que o usa e derruba a
 * clínica. O `down` honesto é apagar as linhas que usariam o valor novo — o
 * schema fica com um valor a mais, sem nada apontando para ele, e é isso que
 * "desfeito" significa aqui.
 */
// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`delete from knowledge_sources where kind = 'faq'`.execute(db);
}
