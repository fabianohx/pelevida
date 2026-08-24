import type Anthropic from "@anthropic-ai/sdk";
import type {
	AgentRunInput,
	AgentRunResult,
	ComposeInput,
	ComposeResult,
	LlmProvider,
	UsoDoModelo,
} from "@pelevia/ports";

/**
 * `LlmProvider` sobre a API da Anthropic.
 *
 * O cliente é injetado em vez de construído aqui: é o que permite testar o
 * adaptador — contabilidade de token, motivo de parada, tradução de chamada de
 * ferramenta — sem chave e sem rede.
 */

export interface PrecoPorMilhao {
	entrada: number;
	saida: number;
	/** Leitura de cache custa uma fração da entrada. */
	leituraDeCache: number;
	escritaDeCache: number;
}

export interface OpcoesDoAdaptador {
	client: Pick<Anthropic, "messages">;
	/** Padrão quando o agente não fixa um. */
	modelPadrao: string;
	/**
	 * Preço em **dólares por milhão de tokens**, por configuração.
	 *
	 * Deliberadamente não é uma tabela no código. Preço muda, e tabela
	 * desatualizada não quebra nada — só faz o relatório de custo mentir, que é
	 * pior do que não ter relatório.
	 */
	preco: PrecoPorMilhao;
}

const CENTAVOS_POR_DOLAR = 100;

function calcularUso(
	usage: Anthropic.Usage | undefined,
	model: string,
	preco: PrecoPorMilhao,
): UsoDoModelo {
	const tokensIn = usage?.input_tokens ?? 0;
	const tokensOut = usage?.output_tokens ?? 0;
	const tokensCacheRead = usage?.cache_read_input_tokens ?? 0;
	const tokensCacheWrite = usage?.cache_creation_input_tokens ?? 0;

	const dolares =
		(tokensIn * preco.entrada +
			tokensOut * preco.saida +
			tokensCacheRead * preco.leituraDeCache +
			tokensCacheWrite * preco.escritaDeCache) /
		1_000_000;

	return {
		tokensIn,
		tokensOut,
		tokensCacheRead,
		tokensCacheWrite,
		costCents: Math.round(dolares * CENTAVOS_POR_DOLAR * 1000) / 1000,
		model,
	};
}

function texto(blocos: Anthropic.ContentBlock[]): string {
	return blocos
		.filter((b): b is Anthropic.TextBlock => b.type === "text")
		.map((b) => b.text)
		.join("")
		.trim();
}

export function anthropicLlm(opts: OpcoesDoAdaptador): LlmProvider {
	return {
		async compose(input: ComposeInput): Promise<ComposeResult> {
			const model = opts.modelPadrao;

			/**
			 * O prompt de sistema é **fixo** e vem primeiro; o que varia por
			 * cliente vai na mensagem. É o que permite o cache de prefixo
			 * funcionar: qualquer byte diferente no prefixo invalida tudo
			 * depois dele.
			 */
			const system =
				"Você escreve uma mensagem curta de WhatsApp em nome de uma clínica de estética.\n" +
				"Use apenas os fatos fornecidos. Não invente data, procedimento ou profissional.\n" +
				"Não prometa resultado — a Resolução CFM 2.336/2023 proíbe.\n" +
				"Tom adulto e direto, sem entusiasmo de vendedor e sem emoji.\n" +
				"Responda apenas com o texto da mensagem.";

			const fatos = Object.entries(input.facts)
				.map(([k, v]) => `- ${k}: ${v}`)
				.join("\n");

			/**
			 * As anotações da clínica vão num bloco próprio, e rotuladas como
			 * anotação. O modelo trata "última visita: há 45 dias" e "quem
			 * indicou: Marina" de formas diferentes, e deve mesmo: o primeiro é
			 * conta do sistema, o segundo é alguém tendo digitado aquilo.
			 */
			const anotacoes = Object.entries(input.clientFields)
				.map(([k, v]) => `- ${k}: ${v}`)
				.join("\n");

			const r = await opts.client.messages.create({
				model,
				max_tokens: 1024,
				cache_control: { type: "ephemeral" },
				system,
				messages: [
					{
						role: "user",
						content:
							`Primeiro nome: ${input.clientFirstName}\n` +
							`Assunto que pode ser citado: ${input.subject ?? "nenhum — fale de forma geral"}\n` +
							`Tipo: ${input.kind}\n` +
							`Tom da clínica: ${input.clinicVoice}\n` +
							`Limite: ${input.maxChars} caracteres\n\n` +
							`Fatos permitidos:\n${fatos}` +
							(anotacoes === ""
								? ""
								: `\n\nO que a clínica anotou sobre ela (use se ajudar, ignore se não):\n${anotacoes}`),
					},
				],
			});

			return {
				body: texto(r.content),
				usedFacts: Object.keys(input.facts),
				uso: calcularUso(r.usage, model, opts.preco),
			};
		},

		async run(input: AgentRunInput): Promise<AgentRunResult> {
			const model = input.model || opts.modelPadrao;

			try {
				const r = await opts.client.messages.create({
					model,
					max_tokens: input.maxTokens,
					cache_control: { type: "ephemeral" },
					system: input.system,
					messages: input.messages.map((m) => ({ role: m.role, content: m.content })),
					tools: input.tools.map((t) => ({
						name: t.name,
						description: t.description,
						input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
					})),
				});

				const toolCalls = r.content
					.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
					.map((b) => ({ id: b.id, capability: b.name, args: b.input }));

				/**
				 * `max_tokens` batido vira `budget`, e **não** um texto que
				 * parece resposta. Resposta truncada é a pior das saídas: ela
				 * passa por completa.
				 */
				const stopReason =
					r.stop_reason === "max_tokens"
						? ("budget" as const)
						: toolCalls.length > 0
							? ("tool_use" as const)
							: ("end" as const);

				return {
					text: texto(r.content),
					toolCalls,
					stopReason,
					uso: calcularUso(r.usage, model, opts.preco),
				};
			} catch (e) {
				/**
				 * Chamada que estoura **também gastou token**. Sem uso na
				 * resposta de erro, o custo por clínica fica subestimado
				 * justamente no dia em que algo está errado e há retentativa.
				 */
				const uso = calcularUso(usageDoErro(e), model, opts.preco);
				return {
					text: "",
					toolCalls: [],
					stopReason: "error",
					uso,
					erro: e instanceof Error ? e.message : String(e),
				};
			}
		},
	};
}

/** A API às vezes devolve `usage` junto do erro. Quando devolve, conta. */
function usageDoErro(e: unknown): Anthropic.Usage | undefined {
	const corpo = (e as { error?: { usage?: Anthropic.Usage } })?.error;
	return corpo?.usage;
}
