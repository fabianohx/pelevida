import { assertDimensoes, DIMENSOES_DO_EMBEDDING, type Embedder } from "@pelevia/ports";

/**
 * O `Embedder`, contra qualquer API no formato de embeddings da OpenAI.
 *
 * **O fornecedor continua em aberto** — está registrado assim em
 * `.fabs-orch/research/DECISOES.md`, e fica aberto de propósito: decidir antes
 * de haver acervo real de clínica para medir é decidir sem dado.
 *
 * O que este adaptador faz é tirar a decisão do caminho crítico. Os três
 * candidatos — Voyage, OpenAI e servidor local (TEI, vLLM, llama.cpp, Ollama) —
 * falam o mesmo formato `POST /embeddings`. Escolher passa a ser uma variável
 * de ambiente, não uma reescrita.
 *
 * O que **não** é variável de ambiente: a dimensão. Ela está fixada em 1536 no
 * tipo e na coluna `vector(1536)`, e um modelo de outra dimensão exige migração
 * de schema mais reprocessamento do acervo inteiro. É por isso que a conferência
 * abaixo estoura antes de o vetor chegar ao banco — lá o erro seria opaco.
 */

export type TransporteDeEmbedding = (
	url: string,
	init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoEmbedder {
	/** `https://api.openai.com/v1`, `https://api.voyageai.com/v1`, `http://localhost:8080/v1`… */
	baseUrl: string;
	apiKey: string;
	/** Guardado junto de cada vetor. É o que diz o que reprocessar. */
	model: string;
	/**
	 * Quantos textos por chamada. Lote grande economiza rede e aumenta o
	 * estrago de uma falha: o lote inteiro volta, e a ingestão recomeça dele.
	 */
	lote?: number;
	transporte?: TransporteDeEmbedding;
}

export class EmbedderIndisponivelError extends Error {
	constructor(readonly status: number) {
		super(
			`O fornecedor de embedding respondeu ${status}. ` +
				"A recuperação continua funcionando por busca textual, com qualidade pior.",
		);
		this.name = "EmbedderIndisponivelError";
	}
}

const LOTE_PADRAO = 96;

export function embedder(opts: OpcoesDoEmbedder): Embedder {
	const http: TransporteDeEmbedding =
		opts.transporte ??
		(async (url, init) => {
			const r = await fetch(url, init);
			return { status: r.status, json: () => r.json() };
		});

	const lote = opts.lote ?? LOTE_PADRAO;

	return {
		dimensions: DIMENSOES_DO_EMBEDDING,
		model: opts.model,

		async embed(textos: string[]): Promise<number[][]> {
			if (textos.length === 0) return [];

			const fora: number[][] = [];

			for (let i = 0; i < textos.length; i += lote) {
				const pedaco = textos.slice(i, i + lote);

				const r = await http(`${opts.baseUrl}/embeddings`, {
					method: "POST",
					headers: {
						authorization: `Bearer ${opts.apiKey}`,
						"content-type": "application/json",
					},
					body: JSON.stringify({ model: opts.model, input: pedaco }),
				});

				if (r.status !== 200) throw new EmbedderIndisponivelError(r.status);

				const corpo = (await r.json()) as {
					data?: Array<{ index?: number; embedding?: number[] }>;
				};

				const dados = corpo.data ?? [];
				if (dados.length !== pedaco.length) {
					throw new Error(
						`Pedi ${pedaco.length} vetores e vieram ${dados.length}. ` +
							"Alinhar pela ordem com tamanhos diferentes associaria o vetor ao texto errado.",
					);
				}

				/**
				 * Ordena pelo `index` que a resposta traz, em vez de confiar na ordem
				 * de chegada. A API promete a ordem; um vetor no texto errado é um
				 * defeito silencioso, e o custo de ordenar é nada.
				 */
				const ordenados = [...dados].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
				const vetores = ordenados.map((d) => d.embedding ?? []);

				/** Antes do banco: lá o erro seria "expected 1536 dimensions" sem contexto. */
				assertDimensoes(vetores);
				fora.push(...vetores);
			}

			return fora;
		},
	};
}
