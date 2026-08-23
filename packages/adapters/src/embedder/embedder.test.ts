import { DIMENSOES_DO_EMBEDDING, DimensaoInesperadaError } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import { EmbedderIndisponivelError, embedder, type TransporteDeEmbedding } from "./index";

/**
 * O `Embedder`.
 *
 * O fornecedor continua em aberto — e é justamente por isso que este adaptador
 * fala o formato que os três candidatos falam. O que **não** é configurável é a
 * dimensão: 1536 está no tipo e na coluna, e um modelo de outra dimensão exige
 * migração mais reprocessamento do acervo inteiro.
 */

function vetor(n: number = DIMENSOES_DO_EMBEDDING): number[] {
	return Array.from({ length: n }, (_, i) => i / n);
}

function comResposta(
	resposta: (corpo: { input: string[] }) => { status: number; json: unknown },
	registro?: Array<{ url: string; corpo: { input: string[]; model: string } }>,
) {
	const transporte: TransporteDeEmbedding = async (url, init) => {
		const corpo = JSON.parse(init.body) as { input: string[]; model: string };
		registro?.push({ url, corpo });
		const r = resposta(corpo);
		return { status: r.status, json: async () => r.json };
	};

	return embedder({
		baseUrl: "https://exemplo.invalido/v1",
		apiKey: "chave",
		model: "modelo-de-teste",
		transporte,
	});
}

const OK = (corpo: { input: string[] }) => ({
	status: 200,
	json: { data: corpo.input.map((_, index) => ({ index, embedding: vetor() })) },
});

describe("o vetor volta certo", () => {
	it("um texto, um vetor", async () => {
		const e = comResposta(OK);
		const r = await e.embed(["oi"]);

		expect(r).toHaveLength(1);
		expect(r[0]).toHaveLength(DIMENSOES_DO_EMBEDDING);
	});

	it("lista vazia não chama a rede", async () => {
		const registro: Array<{ url: string; corpo: { input: string[]; model: string } }> = [];
		const e = comResposta(OK, registro);

		expect(await e.embed([])).toEqual([]);
		expect(registro).toHaveLength(0);
	});

	/** O modelo é o que diz o que reprocessar quando ele mudar. */
	it("expõe o modelo e a dimensão", () => {
		const e = comResposta(OK);
		expect(e.model).toBe("modelo-de-teste");
		expect(e.dimensions).toBe(DIMENSOES_DO_EMBEDDING);
	});

	/**
	 * A API promete a ordem. Confiar nela custa nada e um vetor no texto errado
	 * é um defeito que ninguém nota — o acervo só fica pior.
	 */
	it("ordena pelo índice, não pela ordem de chegada", async () => {
		const e = comResposta((corpo) => ({
			status: 200,
			json: {
				data: corpo.input
					.map((_, index) => ({ index, embedding: vetor().map((x) => x + index) }))
					.reverse(),
			},
		}));

		const r = await e.embed(["a", "b"]);
		expect(r[0]?.[1]).toBeLessThan(r[1]?.[1] as number);
	});
});

describe("a dimensão é conferida antes do banco", () => {
	/**
	 * O critério. No banco o erro seria "expected 1536 dimensions" sem dizer
	 * qual modelo, qual trecho, nem o que fazer a respeito.
	 */
	it("modelo de outra dimensão estoura com a explicação certa", async () => {
		const e = comResposta((corpo) => ({
			status: 200,
			json: { data: corpo.input.map((_, index) => ({ index, embedding: vetor(1024) })) },
		}));

		const erro = await e.embed(["oi"]).catch((x) => x);
		expect(erro).toBeInstanceOf(DimensaoInesperadaError);
		expect((erro as Error).message).toMatch(/migração de schema/);
	});

	/** Vetor faltando é dimensão zero, e cai na mesma conferência. */
	it("resposta sem o campo de vetor não passa", async () => {
		const e = comResposta((corpo) => ({
			status: 200,
			json: { data: corpo.input.map((_, index) => ({ index })) },
		}));

		await expect(e.embed(["oi"])).rejects.toBeInstanceOf(DimensaoInesperadaError);
	});

	/** Contagem diferente associaria vetor a texto errado. Melhor estourar. */
	it("recusa quando vêm menos vetores do que textos", async () => {
		const e = comResposta(() => ({
			status: 200,
			json: { data: [{ index: 0, embedding: vetor() }] },
		}));

		await expect(e.embed(["a", "b"])).rejects.toThrow(/vetores/);
	});
});

describe("quando o fornecedor cai", () => {
	/**
	 * Erra alto e diz o que continua funcionando. Quem chama decide seguir sem
	 * vetor — a recuperação por texto é pior, não ausente.
	 */
	it.each([429, 500, 503, 401])("responde %s e o erro diz da busca textual", async (status) => {
		const e = comResposta(() => ({ status, json: {} }));

		const erro = await e.embed(["oi"]).catch((x) => x);
		expect(erro).toBeInstanceOf(EmbedderIndisponivelError);
		expect((erro as Error).message).toMatch(/busca textual/);
	});
});

describe("o lote", () => {
	it("quebra a lista em chamadas do tamanho pedido", async () => {
		const registro: Array<{ url: string; corpo: { input: string[]; model: string } }> = [];
		const transporte: TransporteDeEmbedding = async (url, init) => {
			const corpo = JSON.parse(init.body) as { input: string[]; model: string };
			registro.push({ url, corpo });
			return {
				status: 200,
				json: async () => ({
					data: corpo.input.map((_, index) => ({ index, embedding: vetor() })),
				}),
			};
		};

		const e = embedder({
			baseUrl: "https://exemplo.invalido/v1",
			apiKey: "k",
			model: "m",
			lote: 2,
			transporte,
		});

		const r = await e.embed(["a", "b", "c", "d", "e"]);

		expect(r).toHaveLength(5);
		expect(registro).toHaveLength(3);
		expect(registro.map((x) => x.corpo.input.length)).toEqual([2, 2, 1]);
	});

	it("manda o modelo em toda chamada", async () => {
		const registro: Array<{ url: string; corpo: { input: string[]; model: string } }> = [];
		const e = comResposta(OK, registro);
		await e.embed(["a"]);

		expect(registro[0]?.corpo.model).toBe("modelo-de-teste");
		expect(registro[0]?.url).toBe("https://exemplo.invalido/v1/embeddings");
	});
});
