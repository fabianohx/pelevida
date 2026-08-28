import { comClinica } from "@pelevia/app-kit";
import {
	centsParaMillicents,
	type executarAgente,
	type RegistroDeExecucao,
	TETO_ATENDIMENTO_MENSAL_MILLICENTS,
} from "@pelevia/core";
import { gravarExecucao } from "@pelevia/tenancy";

/**
 * As portas do runtime para quem roda o agente de atendimento a partir de uma
 * tela.
 *
 * Existe porque três caminhos precisam exatamente disto — responder no ensaio,
 * resumir a conversa e destilar o guia de estilo — e os três estavam montando o
 * mesmo objeto com o mesmo `registrarExecucao` dentro. Três cópias de um
 * registro de custo é a forma mais fácil de uma delas parar de gravar sem
 * ninguém notar: o sintoma seria a conta do mês vindo menor.
 *
 * O `llm` fica **de fora** de propósito. Ele muda dentro do mesmo turno — a
 * resposta sai no motor do atendimento e o resumo no motor barato da clínica —
 * e deixá-lo aqui obrigaria a compor o objeto e sobrescrever um campo dele logo
 * em seguida. Campo sobrescrito é onde alguém um dia esquece de sobrescrever.
 */

export type PortasSemModelo = Omit<Parameters<typeof executarAgente>[3], "llm">;

export interface ContextoDaExecucao {
	/** Vai para o detalhe da execução, e é o que separa ensaio de conversa real. */
	origem: string;
	/** Qual modelo rodou. Resposta e resumo usam modelos diferentes. */
	modelo: string;
	/** `resposta`, `resumo`, `guia`. Sem isso a conta do mês não se explica. */
	etapa: string;
	/** O que já foi gasto no mês. Lido uma vez, antes de gastar o primeiro token. */
	gasto: number;
	/** Acrescenta ao detalhe gravado. */
	detalhe?: Record<string, unknown>;
}

export function portasDoAtendimento(c: ContextoDaExecucao): PortasSemModelo {
	return {
		gastoDoMes: async () => c.gasto,
		tetoMensalMillicents: () => TETO_ATENDIMENTO_MENSAL_MILLICENTS,
		/**
		 * Estoura de propósito. O agente de atendimento tem zero capacidades
		 * concedidas, então o runtime recusa antes de chegar aqui; se chegar, é
		 * bug, e bug que executa em silêncio é pior que bug que para.
		 */
		executarFerramenta: async (cap) => {
			throw new Error(`O agente de atendimento não tem capacidade nenhuma, e pediu ${cap}.`);
		},
		/**
		 * `comClinica` de novo, e não a transação de leitura: aquela já fechou, e
		 * tinha que fechar — o modelo demorou segundos entre uma e outra. Reabrir
		 * pelo portão custa uma leitura de sessão por execução e mantém o portão
		 * sendo o único caminho até o banco.
		 */
		registrarExecucao: async (dados: RegistroDeExecucao) => {
			await comClinica("agents.write", (tx) =>
				gravarExecucao(tx, {
					agentId: dados.agentId,
					outcome: dados.outcome,
					tokensIn: dados.uso.tokensIn,
					tokensOut: dados.uso.tokensOut,
					custoMillicents: centsParaMillicents(dados.uso.costCents),
					detalhe: {
						...dados.detalhe,
						...c.detalhe,
						origem: c.origem,
						etapa: c.etapa,
						modelo: c.modelo,
					},
					chamadas: dados.chamadas,
				}),
			);
		},
	};
}
