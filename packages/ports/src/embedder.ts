/**
 * Vetorização de texto para o acervo.
 *
 * **Porta separada do `LlmProvider`, de propósito.** Os dois têm modos de falha
 * e fornecedores diferentes, e reembedar um acervo quando o modelo muda é uma
 * *migração* — precisa de uma interface a que se possa fixar uma versão. Como
 * método do `LlmProvider`, trocar o modelo de conversa arrastaria junto a
 * necessidade de reprocessar todo o acervo de todas as clínicas.
 *
 * A dimensão está fixada em 1536 no tipo e na coluna `vector(1536)`. Mudar de
 * modelo para um de outra dimensão é migração de schema mais reprocessamento —
 * o tipo diz isso na cara, em vez de deixar descobrir em produção.
 */

export const DIMENSOES_DO_EMBEDDING = 1536 as const;

export interface Embedder {
	readonly dimensions: typeof DIMENSOES_DO_EMBEDDING;
	/** Identifica o modelo. Guardado junto do vetor para saber o que reprocessar. */
	readonly model: string;
	embed(textos: string[]): Promise<number[][]>;
}

export class DimensaoInesperadaError extends Error {
	constructor(
		readonly esperado: number,
		readonly recebido: number,
	) {
		super(
			`Embedding com ${recebido} dimensões, esperado ${esperado}. ` +
				"Trocar de modelo de embedding é migração de schema mais reprocessamento " +
				"do acervo inteiro, não troca de variável de ambiente.",
		);
		this.name = "DimensaoInesperadaError";
	}
}

/** Confere a dimensão antes de o vetor chegar ao banco, onde o erro seria opaco. */
export function assertDimensoes(vetores: number[][]): void {
	for (const v of vetores) {
		if (v.length !== DIMENSOES_DO_EMBEDDING) {
			throw new DimensaoInesperadaError(DIMENSOES_DO_EMBEDDING, v.length);
		}
	}
}
