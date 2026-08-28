import type { Embedder } from "@pelevia/ports";
import { embedder } from "./index";

/**
 * O embedder da plataforma, montado a partir do ambiente.
 *
 * **OpenAI `text-embedding-3-small`**, decidido em 2026-08-23 e registrado em
 * `.fabs-orch/research/DECISOES.md`. Duas razões, nesta ordem:
 *
 * 1. **1536 dimensões nativas.** É exatamente o que `DIMENSOES_DO_EMBEDDING` e
 *    a coluna `vector(1536)` exigem. Fornecedor de outra dimensão custaria
 *    migração de schema mais reprocessamento do acervo de toda a frota.
 * 2. **$0,02 por milhão de tokens**, o mais barato dos candidatos com preço
 *    publicado — GLM `embedding-3` sai a ~$0,07, Kimi não publica, e a
 *    Anthropic não vende embedding.
 *
 * O preço, na prática, é ruído: o acervo inteiro de uma clínica cabe em poucos
 * milhões de tokens, o que dá centavos. O que decidiu foi a dimensão.
 *
 * **Configuração é da plataforma, não da clínica.** Ao contrário do motor de
 * chat, que tem catálogo por clínica em `llm_engines`, aqui é uma chave só para
 * a frota: o vetor de uma clínica nunca é comparado com o de outra, mas trocar
 * de modelo é reprocessar tudo, e isso é decisão de plataforma. A coluna
 * `knowledge_chunks.embedding_model` é quem registra, por linha, o que
 * reprocessar quando esse dia chegar.
 */

/** Falta variável de ambiente. Erro de operação, e nomeado — não um 401 opaco. */
export class EmbedderNaoConfiguradoError extends Error {
	constructor(readonly variavel: string) {
		super(`${variavel} não está no ambiente. O acervo não indexa sem fornecedor de embedding.`);
		this.name = "EmbedderNaoConfiguradoError";
	}
}

function exigir(nome: string): string {
	const v = process.env[nome];
	if (!v) throw new EmbedderNaoConfiguradoError(nome);
	return v;
}

export function embedderPadrao(): Embedder {
	return embedder({
		baseUrl: exigir("EMBEDDING_BASE_URL"),
		model: exigir("EMBEDDING_MODEL"),
		/**
		 * Mesma convenção de `resolverSegredo` em `@pelevia/tenancy`, escrita de
		 * novo em vez de importada: a chave de embedding é da plataforma e não de
		 * um tenant, e `adapters` importar `tenancy` inverteria a seta da
		 * arquitetura.
		 */
		apiKey: exigir("PELEVIA_SECRET_EMBEDDING"),
	});
}

/**
 * O vetor de um texto, ou `null` quando não há como calculá-lo.
 *
 * **Nunca estoura**, e essa é a decisão que ela carrega. Quem chama usa o vetor
 * para *melhorar* uma resposta — recuperar exemplos parecidos, achar o que a
 * cliente já conversou —, e nenhum desses caminhos deve derrubar a conversa
 * porque o fornecedor de embedding piscou. Sem vetor, a busca cai no texto e a
 * memória longa fica de fora: pior é melhor que ausente, que é a mesma escolha
 * que a ingestão do acervo já faz.
 *
 * Existia duas vezes, escrita nas duas pontas do mesmo trabalho — uma engolindo
 * o erro e a outra deixando subir. Duas cópias de uma decisão são duas decisões,
 * e a que diverge é sempre a que ninguém está lendo.
 */
export async function vetorDe(texto: string): Promise<number[] | null> {
	try {
		const [v] = await embedderPadrao().embed([texto]);
		return v ?? null;
	} catch {
		return null;
	}
}
