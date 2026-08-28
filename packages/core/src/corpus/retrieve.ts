/**
 * Seleção de trechos para um prompt.
 *
 * A regra que este arquivo carrega é uma só, e é a mais importante do acervo:
 * **trecho `sensitive` nunca chega a um agente criado pela clínica**, qualquer
 * que seja a consulta.
 *
 * Ela é feita valer três vezes, de propósito:
 *
 * 1. O piso de privacidade vai na consulta, então o banco nem devolve.
 * 2. O resultado é filtrado de novo aqui, porque um `where` some num refactor.
 * 3. O tipo de retorno de um agente da clínica não admite `sensitive`, então
 *    passar adiante um trecho sensível não compila.
 */

export type Proveniencia = "builtin" | "tenant";
export type PrivacidadeDoTrecho = "public" | "sensitive";

/**
 * Um trecho que **já foi classificado**.
 *
 * A ausência de `unclassified` neste tipo é o que impede um trecho não
 * classificado de ser selecionado por engano: não existe valor para
 * representá-lo.
 */
export interface TrechoClassificado {
	id: string;
	sourceId: string;
	body: string;
	privacy: PrivacidadeDoTrecho;
	/** Quanto mais alto, mais próximo da consulta. */
	score: number;
}

/** Trecho seguro para qualquer agente. */
export interface TrechoPublico extends TrechoClassificado {
	privacy: "public";
}

export interface ConsultaAoAcervo {
	texto: string;
	/** Camada global (`null`) mais a do agente. */
	agentId: string | null;
	limite: number;
	/** O banco não deve devolver nada acima disto. */
	privacidadePermitida: readonly PrivacidadeDoTrecho[];
}

/**
 * Quão parecido um trecho precisa ser para entrar no prompt.
 *
 * `order by ... limit 6` ordena, não julga: sem piso, uma clínica com uma FAQ
 * só recebe essa FAQ em **toda** conversa, inclusive nas que não têm nada a ver
 * — e trecho irrelevante no prompt é matéria-prima de resposta errada, porque o
 * modelo tende a usar o que lhe deram.
 *
 * Vale só para a busca por vetor. A textual já se filtra sozinha: quem não casa
 * nenhum termo não aparece.
 */
export const LIMIAR_DO_ACERVO = 0.3;

export interface PortaDeBusca {
	buscar(q: ConsultaAoAcervo): Promise<TrechoClassificado[]>;
}

/**
 * O que cada procedência pode ler.
 *
 * Agente embutido com permissão clínica lê o sensível; agente da clínica, nunca
 * — e não é configurável, porque a decisão 20 diz que capacidade clínica não é
 * concedível a agente de clínica.
 */
export function privacidadePermitida(
	proveniencia: Proveniencia,
	temCapacidadeClinica: boolean,
): PrivacidadeDoTrecho[] {
	if (proveniencia === "builtin" && temCapacidadeClinica) return ["public", "sensitive"];
	return ["public"];
}

export interface OpcoesDeRecuperacao {
	proveniencia: Proveniencia;
	temCapacidadeClinica?: boolean;
	agentId: string | null;
	limite?: number;
}

/** Recuperação para agente da clínica. O tipo já garante que só sai público. */
export async function recuperarParaTenant(
	porta: PortaDeBusca,
	texto: string,
	opts: Omit<OpcoesDeRecuperacao, "proveniencia" | "temCapacidadeClinica">,
): Promise<TrechoPublico[]> {
	const achados = await porta.buscar({
		texto,
		agentId: opts.agentId,
		limite: opts.limite ?? 8,
		privacidadePermitida: ["public"],
	});

	// Filtra de novo. O `where` da consulta é a primeira defesa; esta é a que
	// sobrevive a alguém reescrever a consulta.
	return achados.filter((t): t is TrechoPublico => t.privacy === "public");
}

/** Recuperação para agente embutido, que pode ter permissão clínica. */
export async function recuperarParaBuiltin(
	porta: PortaDeBusca,
	texto: string,
	opts: Omit<OpcoesDeRecuperacao, "proveniencia">,
): Promise<TrechoClassificado[]> {
	const permitida = privacidadePermitida("builtin", opts.temCapacidadeClinica === true);
	const achados = await porta.buscar({
		texto,
		agentId: opts.agentId,
		limite: opts.limite ?? 8,
		privacidadePermitida: permitida,
	});
	return achados.filter((t) => permitida.includes(t.privacy));
}
