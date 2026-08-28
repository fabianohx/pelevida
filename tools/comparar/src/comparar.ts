import { llmDoMotor, vetorDe } from "@pelevia/adapters";
import {
	avaliarTurno,
	type Defeito,
	type ExemploDeEstilo,
	executarAgente,
	type LembrancaDaCliente,
	planejarConversa,
	recuperarParaTenant,
} from "@pelevia/core";
import {
	exemplosFixos,
	garantirPrimeiroAgente,
	lerPromptMestre,
	lerRegras,
	type MotorConfigurado,
	motorDoAgente,
	portaDeBusca,
	recuperarExemplos,
	withTenant,
} from "@pelevia/tenancy";
import { janelaAte, type Roteiro, type Turno } from "./roteiros";

/**
 * A execução da comparação.
 *
 * O ponto do arquivo é uma linha só: **`planejarConversa` roda uma vez por
 * turno, e o `plano` resultante é entregue igual aos dois motores.** Se cada um
 * montasse o próprio prompt, uma diferença de recuperação — um exemplo a mais,
 * uma lembrança a menos — apareceria como diferença de modelo, e a comparação
 * mediria a si mesma.
 *
 * Nada aqui grava conversa. O histórico vem do roteiro, não do banco, e a única
 * coisa que se lê da clínica é o que o prompt precisa: o agente, o prompt-mestre,
 * os exemplos de estilo e o acervo.
 */

export interface RespostaDeUmMotor {
	engineId: string;
	model: string;
	texto: string;
	/** Vazio quando o modelo falhou; o motivo vai em `erro`. */
	erro?: string;
	defeitos: Defeito[];
	tamanho: number;
	tokensIn: number;
	tokensOut: number;
	centavos: number;
}

export interface TurnoComparado {
	numero: number;
	turno: Turno;
	/** Verdadeiro quando a trava determinística resolveu antes do modelo. */
	escalou: boolean;
	motivo: string;
	/** Quanto do prompt é o mesmo para os dois. Serve para conferir o controle. */
	tokensDoPrompt: number;
	respostas: RespostaDeUmMotor[];
}

export interface RoteiroComparado {
	roteiro: Roteiro;
	turnos: TurnoComparado[];
}

export async function compararRoteiro(
	tenantId: string,
	roteiro: Roteiro,
	engineIds: readonly string[],
): Promise<RoteiroComparado> {
	const motores = await Promise.all(engineIds.map((id) => motorDoAgente(tenantId, id)));

	/**
	 * O que a clínica traz para o prompt é lido **uma vez** e reusado em todos os
	 * turnos e nos dois motores. Reler por turno não mudaria o resultado e
	 * gastaria transação; reler por motor abriria a porta para eles receberem
	 * exemplos diferentes, que é exatamente o que esta ferramenta não pode fazer.
	 */
	const daClinica = await withTenant(tenantId, async (tx) => {
		/**
		 * O primeiro da frota, e não "o que atende" — a comparação roda contra a
		 * clínica de desenvolvimento, que pode não ter ninguém no canal.
		 */
		const agente = await garantirPrimeiroAgente(tx);
		return {
			agente,
			promptMestre: await lerPromptMestre(tx),
			exemplos: await exemplosFixos(tx, agente.id),
			regras: await lerRegras(tx, agente.id, { somenteLigadas: true }),
		};
	});

	const turnos: TurnoComparado[] = [];

	for (const [i, turno] of roteiro.turnos.entries()) {
		const janela = janelaAte(roteiro, i);

		/**
		 * A recuperação por semelhança depende da mensagem, então roda por turno —
		 * mas roda **uma vez**, e o resultado vai para os dois motores.
		 */
		const vetor = await vetorDe(turno.cliente);
		const { trechos, parecidos } = await withTenant(tenantId, async (tx) => ({
			/**
			 * Com o vetor, como a tela faz.
			 *
			 * Sem ele a busca cai no caminho textual, que junta os termos com **e** —
			 * e comparar dois motores contra um prompt que a produção nunca monta
			 * mede a ferramenta, não os motores.
			 */
			trechos: await recuperarParaTenant(
				portaDeBusca(tx, vetor ? { embedding: vetor } : {}),
				turno.cliente,
				{ agentId: daClinica.agente.id, limite: 6 },
			),
			parecidos: vetor ? await recuperarExemplos(tx, daClinica.agente.id, vetor) : [],
		}));

		const plano = planejarConversa({
			mensagem: turno.cliente,
			janela,
			resumo: "",
			promptMestre: daClinica.promptMestre,
			promptDoAgente: daClinica.agente.prompt,
			regras: daClinica.regras,
			guiaDeEstilo: daClinica.agente.guiaDeEstilo,
			exemplosFixos: daClinica.exemplos.map(
				(e): ExemploDeEstilo => ({ pergunta: e.pergunta, resposta: e.resposta }),
			),
			exemplosSimilares: parecidos,
			/** O roteiro não simula memória longa: ela viria de outra conversa. */
			memoriaDaCliente: [] as LembrancaDaCliente[],
			trechos,
		});

		if (plano.acao === "escalar") {
			/**
			 * Trava determinística: os dois motores param no mesmo lugar, sem gastar
			 * um token. Aparece no relatório porque é resultado — é o pedaço da
			 * qualidade que não depende de qual modelo se escolhe.
			 */
			turnos.push({
				numero: i + 1,
				turno,
				escalou: true,
				motivo: plano.motivo,
				tokensDoPrompt: 0,
				respostas: [],
			});
			continue;
		}

		const respostas = await Promise.all(
			motores.map((m) =>
				responderCom(
					m,
					plano.system,
					plano.mensagens,
					daClinica.agente,
					trechos.map((t) => t.body),
				),
			),
		);

		turnos.push({
			numero: i + 1,
			turno,
			escalou: false,
			motivo: plano.motivo,
			tokensDoPrompt: Math.ceil(plano.system.length / 4),
			respostas,
		});
	}

	return { roteiro, turnos };
}

type Agente = Awaited<ReturnType<typeof garantirPrimeiroAgente>>;

async function responderCom(
	motor: MotorConfigurado,
	system: string,
	mensagens: Parameters<typeof executarAgente>[2],
	agente: Agente,
	/** Os trechos do acervo deste turno: é contra eles que "inventou" se decide. */
	fontes: readonly string[],
): Promise<RespostaDeUmMotor> {
	const r = await executarAgente(
		{
			id: agente.id,
			proveniencia: "tenant",
			nome: agente.nome,
			prompt: agente.prompt,
			model: motor.model,
			tokenBudget: agente.tetoDeTokens,
			capacidades: [],
		},
		system,
		mensagens,
		{
			llm: llmDoMotor(motor),
			/**
			 * Comparar não é atender: nada aqui vira `agent_runs` nem entra na conta
			 * do mês da clínica. O custo sai calculado no relatório, do catálogo.
			 *
			 * O teto fica alto e o gasto zerado de propósito. O teto mensal existe
			 * para proteger a conta de uma clínica em produção; aqui quem paga é
			 * quem rodou o comando, sabendo quanto custa, e um teto herdado faria a
			 * comparação parar no meio por um motivo que não tem a ver com ela.
			 */
			registrarExecucao: async () => {},
			executarFerramenta: async () => {
				throw new Error("o agente de atendimento não tem ferramenta");
			},
			gastoDoMes: async () => 0,
			tetoMensalMillicents: () => Number.MAX_SAFE_INTEGER,
		},
	);

	/**
	 * O custo vem do adaptador, e **não** de uma conta feita aqui.
	 *
	 * A primeira versão multiplicava `tokensIn` pelo preço de entrada e ignorava
	 * os tokens servidos do cache, que têm preço próprio — a conta saía barata
	 * demais exatamente nos modelos que mais usam cache, que são os que se quer
	 * avaliar. `tokensIn` já vem líquido dos cacheados; somar os dois preços é
	 * trabalho do adaptador, que é onde a tabela do fornecedor mora.
	 */
	const base = {
		engineId: motor.id,
		model: motor.model,
		tokensIn: r.uso.tokensIn,
		tokensOut: r.uso.tokensOut,
		centavos: r.uso.costCents,
	};

	if (r.outcome !== "ok") {
		return { ...base, texto: "", erro: r.motivo, defeitos: [], tamanho: 0 };
	}

	const { defeitos, tamanho } = avaliarTurno(r.texto, fontes);
	return { ...base, texto: r.texto, defeitos, tamanho };
}
