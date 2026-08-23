import { DIMENSOES_DO_EMBEDDING } from "@pelevia/ports";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EmbedderNaoConfiguradoError, embedderPadrao } from "./padrao";

/**
 * O embedder montado do ambiente.
 *
 * O que importa aqui é a **falha**: sem variável, o erro tem que dizer qual
 * variável falta. Deixar passar produziria um 401 do fornecedor no meio de uma
 * ingestão noturna, que é o pior lugar para descobrir configuração errada.
 */

const VARIAVEIS = ["EMBEDDING_BASE_URL", "EMBEDDING_MODEL", "PELEVIA_SECRET_EMBEDDING"] as const;

const original = new Map<string, string | undefined>();

beforeEach(() => {
	for (const v of VARIAVEIS) {
		original.set(v, process.env[v]);
		delete process.env[v];
	}
});

afterEach(() => {
	for (const [k, v] of original) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
});

function configurar(): void {
	process.env.EMBEDDING_BASE_URL = "https://api.openai.com/v1";
	process.env.EMBEDDING_MODEL = "text-embedding-3-small";
	process.env.PELEVIA_SECRET_EMBEDDING = "sk-de-teste";
}

describe("o embedder da plataforma", () => {
	it.each(VARIAVEIS)("recusa montar sem %s, e diz qual falta", (faltando) => {
		configurar();
		delete process.env[faltando];

		expect(() => embedderPadrao()).toThrow(EmbedderNaoConfiguradoError);
		expect(() => embedderPadrao()).toThrow(faltando);
	});

	it("sai com o modelo do ambiente, porque é ele que vai junto de cada vetor", () => {
		configurar();
		expect(embedderPadrao().model).toBe("text-embedding-3-small");
	});

	/**
	 * A dimensão não é configurável e o tipo já diz isso. O teste existe para o
	 * dia em que alguém tentar torná-la configurável por variável de ambiente:
	 * mudar de 1536 é migração de schema mais reprocessamento, não `.env`.
	 */
	it("prende a dimensão em 1536, sem olhar para o ambiente", () => {
		configurar();
		process.env.EMBEDDING_MODEL = "um-modelo-de-3072";
		expect(embedderPadrao().dimensions).toBe(DIMENSOES_DO_EMBEDDING);
	});
});
