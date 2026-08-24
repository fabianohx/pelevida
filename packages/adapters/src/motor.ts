import Anthropic from "@anthropic-ai/sdk";
import type { LlmProvider } from "@pelevia/ports";
import { anthropicLlm, type PrecoPorMilhao } from "./anthropic/llm";
import { openaiLlm } from "./openai/llm";

/**
 * De uma linha de `llm_engines` para um `LlmProvider`.
 *
 * O tipo de entrada é declarado aqui em vez de importado de `@pelevia/tenancy`:
 * `adapters` importar `tenancy` inverteria a seta da arquitetura por um objeto
 * de cinco campos. São estruturalmente compatíveis com `MotorConfigurado`, e é
 * isso que deixa o resultado de `motorDaClinica` passar direto.
 *
 * `kind` é a única coisa que decide qual adaptador sai daqui. O banco já recusa
 * um `kind` fora da lista, então o `default` abaixo é a segunda tranca: ele
 * existe para o dia em que alguém adicionar um valor ao `check` e esquecer
 * deste arquivo.
 */

export interface MotorParaProvider {
	kind: string;
	model: string;
	/** Nulo usa o endereço padrão do fornecedor. */
	baseUrl: string | null;
	apiKey: string;
	preco: PrecoPorMilhao;
}

/** Onde o formato `/chat/completions` mora quando o catálogo não diz. */
const OPENAI_PADRAO = "https://api.openai.com/v1";

export class MotorSemAdaptadorError extends Error {
	constructor(readonly kind: string) {
		super(
			`Não existe adaptador para motor do tipo "${kind}". ` +
				"O catálogo aceitou e o código não implementa — as duas listas divergiram.",
		);
		this.name = "MotorSemAdaptadorError";
	}
}

export function llmDoMotor(motor: MotorParaProvider): LlmProvider {
	switch (motor.kind) {
		case "anthropic":
			return anthropicLlm({
				client: new Anthropic({
					apiKey: motor.apiKey,
					...(motor.baseUrl === null ? {} : { baseURL: motor.baseUrl }),
				}),
				modelPadrao: motor.model,
				preco: motor.preco,
			});

		case "openai":
			return openaiLlm({
				baseUrl: motor.baseUrl ?? OPENAI_PADRAO,
				apiKey: motor.apiKey,
				modelPadrao: motor.model,
				preco: motor.preco,
			});

		default:
			throw new MotorSemAdaptadorError(motor.kind);
	}
}
