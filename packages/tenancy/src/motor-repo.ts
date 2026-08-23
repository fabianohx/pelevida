import type { ControlDatabase, LlmEngineKind } from "@pelevia/db";
import type { Kysely } from "kysely";
import { controlDb } from "./control";
import { MotorIndisponivelError, TenantNotFoundError } from "./errors";
import { resolverSegredo, type SecretResolver } from "./segredo";

/**
 * Qual motor de IA atende esta clínica.
 *
 * Mesma forma de `abrirRegistro` em `pools.ts`: lê o catálogo, resolve o
 * segredo, e **falha** quando o catálogo aponta para algo que não serve. Cair
 * num padrão silencioso aqui seria a clínica rodando no modelo errado sem
 * ninguém ver a conta mudar.
 *
 * Quem escolhe é a plataforma. Não existe caminho por onde a clínica altere
 * isto, e é de propósito — decisão 14, preço único.
 */

/**
 * Dólares por milhão de tokens.
 *
 * Os mesmos quatro campos de `PrecoPorMilhao` em `@pelevia/adapters`, declarados
 * aqui em vez de importados: `tenancy` importar `adapters` inverteria a seta da
 * arquitetura por um tipo de quatro números. São estruturalmente compatíveis, e
 * é isso que deixa passar direto para `anthropicLlm`.
 */
export interface PrecoDoMotor {
	entrada: number;
	saida: number;
	leituraDeCache: number;
	escritaDeCache: number;
}

export interface MotorConfigurado {
	id: string;
	kind: LlmEngineKind;
	model: string;
	/** Nulo usa o endereço padrão do SDK. */
	baseUrl: string | null;
	apiKey: string;
	preco: PrecoDoMotor;
}

export interface MotorDeps {
	control?: Kysely<ControlDatabase>;
	resolveSecret?: SecretResolver;
	/** Injetado nos testes. Em produção vem de `LLM_ENGINE_PADRAO`. */
	engineIdPadrao?: string;
}

export async function motorDaClinica(
	tenantId: string,
	deps: MotorDeps = {},
): Promise<MotorConfigurado> {
	const control = deps.control ?? controlDb();

	const clinica = await control
		.selectFrom("tenants")
		.select("llm_engine_id")
		.where("id", "=", tenantId)
		.executeTakeFirst();

	if (!clinica) throw new TenantNotFoundError(tenantId);

	/**
	 * Nulo é o caminho normal, não a exceção: quase toda clínica roda no motor
	 * padrão, e o padrão mora num lugar só para poder mudar de uma vez.
	 */
	const padrao = deps.engineIdPadrao ?? process.env.LLM_ENGINE_PADRAO;
	const engineId = clinica.llm_engine_id ?? padrao;

	if (!engineId) {
		throw new MotorIndisponivelError(
			"(padrão)",
			"a clínica não fixa motor e LLM_ENGINE_PADRAO não está configurado",
		);
	}

	const motor = await control
		.selectFrom("llm_engines")
		.select([
			"id",
			"kind",
			"base_url",
			"model",
			"secret_ref",
			"status",
			"price_in",
			"price_out",
			"price_cache_read",
			"price_cache_write",
		])
		.where("id", "=", engineId)
		.executeTakeFirst();

	if (!motor) throw new MotorIndisponivelError(engineId, "não está no catálogo");
	if (motor.status === "retired") throw new MotorIndisponivelError(engineId, "aposentado");

	const apiKey = await (deps.resolveSecret ?? resolverSegredo)(motor.secret_ref);

	return {
		id: motor.id,
		kind: motor.kind,
		model: motor.model,
		baseUrl: motor.base_url,
		apiKey,
		/** `numeric` chega como string do driver. Converter aqui é o único lugar. */
		preco: {
			entrada: Number(motor.price_in),
			saida: Number(motor.price_out),
			leituraDeCache: Number(motor.price_cache_read),
			escritaDeCache: Number(motor.price_cache_write),
		},
	};
}
