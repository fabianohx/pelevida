/**
 * A pergunta frequente, e o formato em que ela vira acervo.
 *
 * É o cadastro mais direto do produto: a dona escreve a pergunta que ouve todo
 * dia e a resposta que quer que seja dada. Não passa por análise, não é
 * destilada e não é um exemplo de estilo — é **fato**, e é a diferença entre um
 * agente que escala tudo e um que responde "abrimos das 9h às 14h" porque
 * alguém digitou isso.
 *
 * A tentação aqui é indexar só a resposta, que é o que se quer dizer. Seria o
 * erro: a busca compara o que a **cliente escreveu** com o que está guardado, e
 * quem se parece com "vocês abrem sábado?" é a pergunta, não o horário. Indexar
 * os dois junto custa algumas dezenas de tokens e é o que faz a FAQ ser
 * encontrada.
 *
 * Puro: sem relógio, sem rede, sem banco.
 */

export interface ParDeFaq {
	pergunta: string;
	resposta: string;
}

/**
 * Quanto cabe em cada lado.
 *
 * Uma FAQ que não cabe aqui não é uma FAQ: é um documento, e o acervo já tem
 * espécie para documento. O limite é o que mantém o par recuperável inteiro —
 * um par cortado no meio pelo trecho responde metade da pergunta, que é pior
 * que não responder.
 */
export const MAX_CHARS_DA_PERGUNTA = 200;
export const MAX_CHARS_DA_RESPOSTA = 800;

export type MotivoDeRecusaDeFaq =
	| "pergunta_vazia"
	| "resposta_vazia"
	| "pergunta_longa"
	| "resposta_longa";

export interface FaqValidada {
	ok: true;
	par: ParDeFaq;
	/** O texto que vai para o acervo, com a pergunta junto. */
	corpo: string;
	/** O que aparece na lista da tela. */
	titulo: string;
}

export interface FaqRecusada {
	ok: false;
	motivo: MotivoDeRecusaDeFaq;
	recado: string;
}

const RECADOS: Record<MotivoDeRecusaDeFaq, string> = {
	pergunta_vazia: "Escreva a pergunta como a cliente faria.",
	resposta_vazia: "Escreva a resposta que você quer que seja dada.",
	pergunta_longa: `A pergunta passa de ${MAX_CHARS_DA_PERGUNTA} caracteres. Uma cliente pergunta curto.`,
	resposta_longa: `A resposta passa de ${MAX_CHARS_DA_RESPOSTA} caracteres. Se é mais longa que isso, ela é um documento — cadastre em Documentos.`,
};

function recusa(motivo: MotivoDeRecusaDeFaq): FaqRecusada {
	return { ok: false, motivo, recado: RECADOS[motivo] };
}

/**
 * O título mostrado na lista é a **pergunta**, cortada.
 *
 * É como a dona procura o que cadastrou: ela lembra da pergunta que a cliente
 * faz, não da resposta que ela mesma escreveu.
 */
const MAX_CHARS_DO_TITULO = 80;

export function validarFaq(bruto: ParDeFaq): FaqValidada | FaqRecusada {
	const pergunta = bruto.pergunta.trim();
	const resposta = bruto.resposta.trim();

	if (!pergunta) return recusa("pergunta_vazia");
	if (!resposta) return recusa("resposta_vazia");
	if (pergunta.length > MAX_CHARS_DA_PERGUNTA) return recusa("pergunta_longa");
	if (resposta.length > MAX_CHARS_DA_RESPOSTA) return recusa("resposta_longa");

	return {
		ok: true,
		par: { pergunta, resposta },
		/**
		 * Os rótulos entram no texto indexado de propósito. Sem eles, o trecho
		 * recuperado chega ao prompt como duas frases soltas, e o modelo não sabe
		 * qual delas é a resposta — o que produz um agente respondendo com a
		 * pergunta.
		 */
		corpo: `Pergunta: ${pergunta}\nResposta: ${resposta}`,
		titulo:
			pergunta.length > MAX_CHARS_DO_TITULO
				? `${pergunta.slice(0, MAX_CHARS_DO_TITULO - 1)}…`
				: pergunta,
	};
}
