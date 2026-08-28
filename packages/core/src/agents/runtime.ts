import type {
	AgentRunInput,
	AgentRunResult,
	LlmProvider,
	MensagemDeTurno,
	UsoDoModelo,
} from "@pelevia/ports";
import { avaliarChamada, type Capability, ferramentasDe, type Proveniencia } from "./capability";

/**
 * Uma execução de agente: monta, chama, confere cada ferramenta, grava, para no
 * teto.
 *
 * O teto de token é **parada**, não métrica. Um agente que passa do orçamento
 * aborta e registra o que gastou; truncar em silêncio produziria uma resposta
 * pela metade que parece inteira.
 */

/**
 * O teto de tokens de um agente novo, por execução.
 *
 * Cinquenta mil é o suficiente para um revisor ler uma fila de dezenas e
 * escrever um veredicto, e pouco o bastante para um prompt em laço não
 * consumir a margem de um mês numa noite. A clínica não escolhe este número:
 * decisão 14 é preço único, e teto que a clínica levanta é margem que a
 * plataforma perde sem saber.
 */
export const TETO_DE_TOKENS_PADRAO = 50_000;

/**
 * Quanto uma clínica pode gastar de IA por mês, em milicentavos de dólar.
 *
 * Dois dólares. Uma mensagem composta custa cerca de três centésimos de
 * centavo, e uma revisão de fila algumas dezenas — dá milhares de mensagens por
 * mês, folgado para a clínica grande e barato contra a mensalidade.
 *
 * O número é da **plataforma**, e não tem tela: decisão 14 é preço único, e
 * teto que a clínica levanta é margem que a plataforma perde sem saber. Quando
 * ele apertar de verdade em alguma clínica, o que muda é o plano dela, não a
 * configuração.
 */
export const TETO_MENSAL_MILLICENTS = 200_000;

/**
 * O teto do **atendimento**, e por que ele é outro.
 *
 * Dez dólares. O motor noturno escreve um lembrete por cliente; o atendimento
 * conversa, com a conversa inteira no prompt e num modelo melhor — uma resposta
 * custa algumas vezes o que custa uma mensagem composta. Somar os dois num teto
 * só faria a conversa da tarde apagar a varredura da madrugada, e a clínica
 * acordaria sem Radar sem nunca ligar uma coisa à outra.
 *
 * O número sai de conta, não de conforto: com o prefixo do prompt servido do
 * cache, uma conversa de doze mensagens custa perto de oito centavos de dólar
 * num modelo da classe Sonnet. Dez dólares dão mais de cem conversas por mês,
 * com folga de um quinto — e a tela mostra o consumo real para corrigir este
 * número com dado em vez de estimativa.
 */
export const TETO_ATENDIMENTO_MENSAL_MILLICENTS = 1_000_000;

export interface AgenteEmExecucao {
	id: string;
	proveniencia: Proveniencia;
	nome: string;
	/** Soma ao prompt-mestre. */
	prompt: string;
	model: string;
	/** Teto por execução. */
	tokenBudget: number;
	capacidades: readonly string[];
}

export interface ChamadaRegistrada {
	capability: string;
	args: unknown;
	permitted: boolean;
	outcome: string;
}

export interface PortasDoRuntime {
	llm: LlmProvider;
	/** Executa uma capacidade já autorizada. */
	executarFerramenta(capability: Capability, args: unknown): Promise<unknown>;
	/** Persiste a execução. Chamado uma vez, no fim, com ou sem erro. */
	registrarExecucao(dados: RegistroDeExecucao): Promise<void>;
	/**
	 * Quanto esta clínica já gastou no mês, em milicentavos.
	 *
	 * O teto mensal por clínica é imposto aqui, e não desenhado num painel:
	 * decisão 14 é preço fixo, e trabalho de agente é custo variável.
	 */
	gastoDoMes(): Promise<number>;
	tetoMensalMillicents(): number;
}

export interface RegistroDeExecucao {
	agentId: string;
	outcome: "ok" | "budget_exceeded" | "error" | "blocked";
	uso: UsoDoModelo;
	chamadas: ChamadaRegistrada[];
	detalhe: Record<string, unknown>;
}

export interface ResultadoDaExecucao {
	outcome: RegistroDeExecucao["outcome"];
	texto: string;
	chamadas: ChamadaRegistrada[];
	uso: UsoDoModelo;
	/** Em português. É o que a tela de execuções mostra. */
	motivo: string;
}

const MILLICENTS_POR_CENT = 1000;

/** Quantas idas e voltas ao modelo antes de desistir. */
const MAX_TURNOS = 6;

/**
 * A conversa que o agente recebe.
 *
 * Sempre uma lista, mesmo quando tem um item só. Uma união com `string` pouparia
 * uma linha no gestor e alargaria a entrada da função onde teto mensal,
 * autorização de capacidade e registro de execução se encontram — que é
 * justamente a que mais convém manter estreita.
 */
export async function executarAgente(
	agente: AgenteEmExecucao,
	system: string,
	mensagens: readonly MensagemDeTurno[],
	portas: PortasDoRuntime,
): Promise<ResultadoDaExecucao> {
	const uso: UsoDoModelo = {
		tokensIn: 0,
		tokensOut: 0,
		tokensCacheRead: 0,
		tokensCacheWrite: 0,
		costCents: 0,
		model: agente.model,
	};
	const chamadas: ChamadaRegistrada[] = [];

	/**
	 * O teto mensal é conferido **antes** de gastar o primeiro token. Conferir
	 * depois transformaria o teto num relatório.
	 */
	const gasto = await portas.gastoDoMes();
	if (gasto >= portas.tetoMensalMillicents()) {
		const motivo =
			"O limite mensal de uso de IA desta clínica foi atingido. " +
			"Os agentes voltam a rodar no início do próximo mês.";
		await portas.registrarExecucao({
			agentId: agente.id,
			outcome: "blocked",
			uso,
			chamadas,
			detalhe: { gastoDoMes: gasto },
		});
		return { outcome: "blocked", texto: "", chamadas, uso, motivo };
	}

	const ferramentas = ferramentasDe(agente.proveniencia, agente.capacidades).map((f) => ({
		name: f.name as string,
		description: f.description,
		inputSchema: { type: "object", properties: {} } as Record<string, unknown>,
	}));

	const conversa: AgentRunInput["messages"] = [...mensagens];
	let ultimo: AgentRunResult | null = null;

	for (let turno = 0; turno < MAX_TURNOS; turno++) {
		const restante = agente.tokenBudget - (uso.tokensIn + uso.tokensOut);
		if (restante <= 0) break;

		const r = await portas.llm.run({
			system,
			messages: conversa,
			tools: ferramentas,
			maxTokens: Math.min(restante, 4096),
			model: agente.model,
		});
		ultimo = r;

		uso.tokensIn += r.uso.tokensIn;
		uso.tokensOut += r.uso.tokensOut;
		uso.tokensCacheRead += r.uso.tokensCacheRead;
		uso.tokensCacheWrite += r.uso.tokensCacheWrite;
		uso.costCents += r.uso.costCents;

		if (r.stopReason === "error") {
			const motivo = "O modelo não respondeu. Nada foi enviado e nada mudou.";
			await portas.registrarExecucao({
				agentId: agente.id,
				outcome: "error",
				uso,
				chamadas,
				detalhe: { erro: r.erro },
			});
			return { outcome: "error", texto: "", chamadas, uso, motivo };
		}

		if (r.stopReason === "budget" || uso.tokensIn + uso.tokensOut >= agente.tokenBudget) {
			return finalizarPorTeto(agente, uso, chamadas, portas);
		}

		if (r.stopReason === "end" || r.toolCalls.length === 0) break;

		// Cada chamada é conferida antes de executar, e registrada dos dois jeitos.
		const respostas: string[] = [];
		for (const c of r.toolCalls) {
			const veredicto = avaliarChamada(agente.proveniencia, agente.capacidades, c.capability);

			if (!veredicto.permitted) {
				chamadas.push({
					capability: c.capability,
					args: c.args,
					permitted: false,
					outcome: veredicto.motivo,
				});
				respostas.push(`${c.capability}: recusado. ${veredicto.motivo}`);
				continue;
			}

			try {
				const saida = await portas.executarFerramenta(c.capability as Capability, c.args);
				chamadas.push({ capability: c.capability, args: c.args, permitted: true, outcome: "ok" });
				respostas.push(`${c.capability}: ${JSON.stringify(saida)}`);
			} catch (e) {
				const msg = e instanceof Error ? e.message : String(e);
				chamadas.push({ capability: c.capability, args: c.args, permitted: true, outcome: msg });
				respostas.push(`${c.capability}: falhou. ${msg}`);
			}
		}

		conversa.push({ role: "assistant", content: r.text || "(chamou ferramenta)" });
		conversa.push({ role: "user", content: respostas.join("\n") });
	}

	const texto = ultimo?.text ?? "";
	await portas.registrarExecucao({
		agentId: agente.id,
		outcome: "ok",
		uso,
		chamadas,
		detalhe: { turnos: conversa.length },
	});
	return { outcome: "ok", texto, chamadas, uso, motivo: "Execução concluída." };
}

async function finalizarPorTeto(
	agente: AgenteEmExecucao,
	uso: UsoDoModelo,
	chamadas: ChamadaRegistrada[],
	portas: PortasDoRuntime,
): Promise<ResultadoDaExecucao> {
	const motivo =
		`O agente "${agente.nome}" atingiu o limite de trabalho por execução e parou. ` +
		"Nada pela metade foi aproveitado.";
	await portas.registrarExecucao({
		agentId: agente.id,
		outcome: "budget_exceeded",
		uso,
		chamadas,
		detalhe: { tokenBudget: agente.tokenBudget },
	});
	// Texto vazio de propósito: resposta parcial é pior que resposta nenhuma,
	// porque passa por completa.
	return { outcome: "budget_exceeded", texto: "", chamadas, uso, motivo };
}

export function centsParaMillicents(c: number): number {
	return Math.round(c * MILLICENTS_POR_CENT);
}
