import type { ExemploDeEstilo } from "../corpus/assemble";
import { semFatosDaClinica } from "./anonimizar";

/**
 * O guia de estilo: o que dá para ler e corrigir.
 *
 * Os exemplos ensinam o modelo; o guia ensina a clínica. São coisas diferentes e
 * as duas precisam existir. Um agente que só imita não é auditável — ninguém
 * consegue dizer *por que* ele falou daquele jeito, e portanto ninguém consegue
 * discordar. O guia é a resposta em português para essa pergunta, e ele é
 * editável: se a dona discorda do que foi destilado, ela reescreve.
 *
 * Ele roda **sob demanda**, num botão, e não a cada conversa. Destilar é caro e
 * o resultado muda pouco; refazer isso a cada mensagem seria pagar todo dia pela
 * mesma frase.
 */

export const SYSTEM_DO_DESTILADOR =
	"Você observa o jeito de escrever de uma pessoa e o descreve em português claro, " +
	"para outra pessoa imitar. Responda só com a descrição.";

/**
 * O guia, cortado no tamanho.
 *
 * Ele entra no pedaço **estável** do prompt, que é servido do cache — e um guia
 * de trinta linhas empurraria o resto para fora do orçamento sem ensinar mais
 * nada que as oito primeiras já ensinam.
 */
export const MAX_CHARS_DO_GUIA = 900;

export function limparGuia(bruto: string): string {
	return bruto.trim().slice(0, MAX_CHARS_DO_GUIA);
}

/**
 * Destilar **muitas** conversas, em dois tempos.
 *
 * A primeira versão lia trinta exemplos e escrevia o guia numa chamada só. Isso
 * serve para uma conversa e não serve para vinte: os exemplos de vinte conversas
 * não cabem num prompt, e cortar nos trinta primeiros faria a análise descrever a
 * conversa mais antiga em vez da atendente.
 *
 * A saída é a mesma — um guia de oito linhas —, mas o caminho passa a ser:
 *
 * ```
 *  lote 1 ─┐
 *  lote 2 ─┼→ observações →  consolidação → guia
 *  lote N ─┘   (o barato)      (o bom)
 * ```
 *
 * **Observar é leitura; consolidar é julgamento.** Por isso o primeiro estágio
 * roda no motor barato, uma vez por lote, e só o segundo paga o bom. Foi o mesmo
 * critério que separou resumir de responder.
 *
 * As observações são descartáveis de propósito: elas não são mostradas nem
 * gravadas. O que a clínica lê e corrige é o guia, e uma tela com quarenta
 * parágrafos de observação intermediária não é auditoria, é um monte de texto.
 */

/**
 * Quantos exemplos por lote de observação.
 *
 * Trinta é onde o padrão de uma pessoa já apareceu — o jeito de falar de alguém
 * se repete rápido. Um lote maior paga mais token para ver de novo o que já viu.
 */
export const EXEMPLOS_POR_LOTE = 30;

/**
 * Quantos exemplos a destilação lê ao todo.
 *
 * Alto de propósito. O corte em trinta existia porque tudo ia num prompt só; com
 * os lotes, o teto passa a ser custo, e o custo caiu dez vezes. Seiscentos são
 * vinte conversas de trinta pares — o que a tela promete aceitar.
 */
export const MAX_EXEMPLOS_PARA_DESTILAR = 600;

/** Em quantos pedaços de trinta uma lista de exemplos é cortada. */
export function lotesDeExemplos(exemplos: readonly ExemploDeEstilo[]): ExemploDeEstilo[][] {
	const lotes: ExemploDeEstilo[][] = [];
	for (let i = 0; i < exemplos.length; i += EXEMPLOS_POR_LOTE) {
		lotes.push(exemplos.slice(i, i + EXEMPLOS_POR_LOTE));
	}
	return lotes;
}

/**
 * O primeiro tempo: o que se observa num lote.
 *
 * Pede **observação com evidência**, não veredicto. "Ela é cordial" é opinião e
 * não ajuda a imitar ninguém; "ela abre com 'Oi, boa tarde!' e fecha com um
 * emoji" é o que outra pessoa consegue repetir. Sem a exigência de citar, o
 * modelo devolve adjetivos — e adjetivo é justamente o que a dona já sabia
 * escrever sozinha.
 */
export function pedidoDeObservacoes(exemplos: readonly ExemploDeEstilo[]): string {
	/**
	 * Mascarado **antes** de o destilador ler.
	 *
	 * O pedido logo abaixo manda citar um trecho que comprove cada observação —
	 * então mandar o par cru é pedir que o horário e o endereço apareçam no guia,
	 * entre aspas, com ar de evidência. O tom sobrevive à máscara; o fato não
	 * precisa atravessar.
	 */
	const corpo = exemplos
		.map(
			(e, i) =>
				`${i + 1}.\nCliente: ${semFatosDaClinica(e.pergunta.trim())}\nAtendente: ${semFatosDaClinica(e.resposta.trim())}`,
		)
		.join("\n\n");

	return `Trechos de conversa entre clientes e a atendente de uma clínica de estética.

${corpo}

Liste o que você observa sobre **como esta atendente escreve**. Uma linha por
observação, e cada uma com um trecho curto entre aspas que a comprove.

Olhe para: saudação, despedida, tamanho das frases, emoji, como trata a cliente,
que palavras ela repete, e como ela diz que não pode responder alguma coisa.

Não elogie, não resuma o assunto das conversas e não escreva nada que você não
consiga comprovar com um trecho.`;
}

/**
 * O segundo tempo: o guia, a partir do que se observou.
 *
 * Recebe as observações de todos os lotes e tem uma instrução que o primeiro
 * estágio não tem: **o que aparece em uma conversa só não é jeito de falar, é
 * acaso**. É a única coisa que a consolidação enxerga e a observação não — ela
 * viu um lote, esta vê todos.
 */
export function pedidoDeConsolidacao(observacoes: readonly string[]): string {
	const corpo = observacoes.map((o, i) => `— Conversa ${i + 1} —\n${o.trim()}`).join("\n\n");

	return `Observações sobre como a atendente de uma clínica escreve, tiradas de
${observacoes.length} conversa(s) diferentes.

${corpo}

Escreva um guia de até 8 linhas para que outra pessoa consiga escrever como ela.

Fique com o que se repete entre conversas. O que aparece uma vez só é acaso, não
jeito de falar — descarte. Onde as conversas discordarem, diga o que ela faz com
mais frequência.

Termine com uma linha sobre **como ela diz que não pode responder alguma coisa**,
que é o que mais importa e o que menos se consegue inventar.

Escreva só o guia, em português do Brasil, na terceira pessoa.`;
}
