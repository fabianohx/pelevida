import type {
	AgentRunInput,
	AgentRunResult,
	ChamadaDeFerramenta,
	ComposeInput,
	ComposeResult,
	LlmProvider,
	MotivoDeParada,
	UsoDoModelo,
} from "@pelevia/ports";
import { pedidoDaComposicao, SYSTEM_DA_COMPOSICAO } from "../composicao";

/**
 * `LlmProvider` sobre qualquer API no formato `POST /chat/completions`.
 *
 * O formato é o mesmo da OpenAI, do GLM, do Kimi, do Together e de um servidor
 * local (vLLM, llama.cpp, Ollama). Escolher passa a ser uma linha em
 * `llm_engines`, não um adaptador novo.
 *
 * O transporte é injetado, como no embedder: é o que permite testar
 * contabilidade de token, motivo de parada e tradução de chamada de ferramenta
 * sem chave e sem rede.
 */

export interface PrecoPorMilhao {
	entrada: number;
	saida: number;
	leituraDeCache: number;
	escritaDeCache: number;
}

export type TransporteDeChat = (
	url: string,
	init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoChat {
	/** `https://api.openai.com/v1`, `https://open.bigmodel.cn/api/paas/v4`, `http://localhost:8000/v1`… */
	baseUrl: string;
	apiKey: string;
	/** Padrão quando o agente não fixa um. */
	modelPadrao: string;
	/**
	 * Dólares por milhão de tokens.
	 *
	 * Vem de `llm_engines`, não de tabela no código, pelo motivo que o adaptador
	 * da Anthropic já registra: preço muda, e tabela desatualizada não quebra
	 * nada — só faz o relatório de custo mentir, que é pior que não ter
	 * relatório.
	 *
	 * `escritaDeCache` existe na interface e vale zero aqui: a OpenAI não cobra
	 * para gravar cache. Zerar é mais honesto que remover o campo — o dia em que
	 * um fornecedor deste formato cobrar, o número tem onde entrar.
	 */
	preco: PrecoPorMilhao;
	transporte?: TransporteDeChat;
}

const CENTAVOS_POR_DOLAR = 100;

/**
 * O separador de nome de ferramenta.
 *
 * As capacidades se chamam `agenda.read`, e **o ponto não é aceito** em nome de
 * função no formato OpenAI (`^[a-zA-Z0-9_-]+$`): a chamada volta 400. O
 * sublinhado duplo não aparece em nenhuma capacidade do catálogo e não aparece
 * por acidente, então a volta é sem ambiguidade — o que um separador de um
 * caractere só não garantiria no dia em que existir uma capacidade com hífen.
 */
const SEPARADOR = "__";

export function nomeParaOpenAI(capacidade: string): string {
	return capacidade.replaceAll(".", SEPARADOR);
}

export function nomeDeOpenAI(nome: string): string {
	return nome.replaceAll(SEPARADOR, ".");
}

interface RespostaDoChat {
	choices?: Array<{
		finish_reason?: string;
		message?: {
			content?: string | null;
			tool_calls?: Array<{
				id?: string;
				function?: { name?: string; arguments?: string };
			}>;
		};
	}>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		prompt_tokens_details?: { cached_tokens?: number };
	};
	error?: { message?: string };
}

function calcularUso(
	usage: RespostaDoChat["usage"],
	model: string,
	preco: PrecoPorMilhao,
): UsoDoModelo {
	const tokensCacheRead = usage?.prompt_tokens_details?.cached_tokens ?? 0;

	/**
	 * **`prompt_tokens` já inclui os que vieram do cache.**
	 *
	 * É o contrário da Anthropic, onde `input_tokens` exclui. Somar os dois sem
	 * subtrair cobraria o token cacheado duas vezes — uma no preço cheio, outra
	 * no de cache — e o erro cresce justamente quando o cache está funcionando,
	 * que é quando ninguém está olhando.
	 */
	const tokensIn = Math.max(0, (usage?.prompt_tokens ?? 0) - tokensCacheRead);
	const tokensOut = usage?.completion_tokens ?? 0;

	const dolares =
		(tokensIn * preco.entrada + tokensOut * preco.saida + tokensCacheRead * preco.leituraDeCache) /
		1_000_000;

	return {
		tokensIn,
		tokensOut,
		tokensCacheRead,
		/** Este formato não cobra escrita de cache. Zero é o número, não a ausência dele. */
		tokensCacheWrite: 0,
		costCents: Math.round(dolares * CENTAVOS_POR_DOLAR * 1000) / 1000,
		model,
	};
}

/**
 * Os argumentos chegam como **string JSON**, não como objeto.
 *
 * String que não parseia vira `{}` em vez de derrubar o turno: o runtime já
 * confere a chamada e registra o desfecho, e um argumento vazio é recusado lá,
 * com motivo, em vez de o turno inteiro morrer sem registro.
 */
function argumentos(bruto: string | undefined): unknown {
	if (!bruto) return {};
	try {
		return JSON.parse(bruto);
	} catch {
		return {};
	}
}

export function openaiLlm(opts: OpcoesDoChat): LlmProvider {
	const http: TransporteDeChat =
		opts.transporte ??
		(async (url, init) => {
			const r = await fetch(url, init);
			return { status: r.status, json: () => r.json() };
		});

	async function chamar(corpo: Record<string, unknown>): Promise<RespostaDoChat> {
		const r = await http(`${opts.baseUrl}/chat/completions`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${opts.apiKey}`,
				"content-type": "application/json",
			},
			body: JSON.stringify(corpo),
		});

		const json = (await r.json()) as RespostaDoChat;
		if (r.status !== 200) {
			throw new Error(json.error?.message ?? `O motor respondeu ${r.status}.`);
		}
		return json;
	}

	return {
		async compose(input: ComposeInput): Promise<ComposeResult> {
			const model = opts.modelPadrao;

			const r = await chamar({
				model,
				/**
				 * `max_completion_tokens` e não `max_tokens`: os modelos de
				 * raciocínio recusam o segundo, e a recusa é 400 na primeira noite.
				 */
				max_completion_tokens: 1024,
				messages: [
					{ role: "system", content: SYSTEM_DA_COMPOSICAO },
					{ role: "user", content: pedidoDaComposicao(input) },
				],
			});

			return {
				body: (r.choices?.[0]?.message?.content ?? "").trim(),
				usedFacts: Object.keys(input.facts),
				uso: calcularUso(r.usage, model, opts.preco),
			};
		},

		async run(input: AgentRunInput): Promise<AgentRunResult> {
			const model = input.model || opts.modelPadrao;

			try {
				const r = await chamar({
					model,
					max_completion_tokens: input.maxTokens,
					messages: [
						{ role: "system", content: input.system },
						...input.messages.map((m) => ({ role: m.role, content: m.content })),
					],
					...(input.tools.length === 0
						? {}
						: {
								tools: input.tools.map((t) => ({
									type: "function",
									function: {
										name: nomeParaOpenAI(t.name),
										description: t.description,
										parameters: t.inputSchema,
									},
								})),
							}),
				});

				const escolha = r.choices?.[0];

				const toolCalls: ChamadaDeFerramenta[] = (escolha?.message?.tool_calls ?? []).map(
					(c, i) => ({
						id: c.id ?? `chamada-${i}`,
						capability: nomeDeOpenAI(c.function?.name ?? ""),
						args: argumentos(c.function?.arguments),
					}),
				);

				/**
				 * `length` vira `budget`, e **não** um texto que parece resposta.
				 * Resposta truncada é a pior das saídas: ela passa por completa.
				 */
				const stopReason: MotivoDeParada =
					escolha?.finish_reason === "length"
						? "budget"
						: toolCalls.length > 0
							? "tool_use"
							: "end";

				return {
					text: (escolha?.message?.content ?? "").trim(),
					toolCalls,
					stopReason,
					uso: calcularUso(r.usage, model, opts.preco),
				};
			} catch (e) {
				/**
				 * Chamada que estoura **também gastou token**, e este formato não
				 * devolve `usage` junto do erro. O uso vai zerado e o custo do mês
				 * fica subestimado nesse ponto — registrado aqui para não parecer
				 * descuido, e é o motivo de o teto mensal ser conferido antes do
				 * primeiro token e não depois do último.
				 */
				return {
					text: "",
					toolCalls: [],
					stopReason: "error",
					uso: calcularUso(undefined, model, opts.preco),
					erro: e instanceof Error ? e.message : String(e),
				};
			}
		},
	};
}
