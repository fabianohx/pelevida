import type { DiaCivil } from "./comportamental";
import type { EspecieDeOportunidade } from "./detectores";

/**
 * Atribuição de desfecho: o que a mensagem causou.
 *
 * O motor só melhora se souber o que funcionou, e "funcionou" aqui tem uma
 * definição estreita de propósito: a cliente **voltou** ou **comprou** dentro
 * da janela, depois da mensagem. Resposta sozinha não é desfecho — "obrigada,
 * depois eu vejo" é uma resposta.
 *
 * A atribuição é por janela, não por causalidade provada. Uma cliente pode ter
 * voltado por conta própria; o número que sai daqui é uma correlação, e é assim
 * que ele é rotulado na tela.
 */

/**
 * Quantos dias depois da mensagem ainda contam.
 *
 * Trinta. Um retorno em quarenta dias provavelmente teria acontecido de
 * qualquer jeito, e creditá-lo à mensagem infla a taxa que a clínica usa para
 * decidir se o produto vale.
 */
export const JANELA_DE_ATRIBUICAO_DIAS = 30;

export interface OportunidadeParaAtribuir {
	id: string;
	clientId: string;
	especie: EspecieDeOportunidade;
	/** Quando a mensagem saiu. Nulo se nunca saiu — e aí não há o que atribuir. */
	enviadaEm: DiaCivil | null;
}

export interface EventoDaCliente {
	clientId: string;
	dia: DiaCivil;
	tipo: "reply" | "booking" | "attendance" | "purchase";
	valorCents: number;
}

export interface Desfecho {
	opportunityId: string;
	respondeu: boolean;
	marcou: boolean;
	compareceu: boolean;
	compradoCents: number;
	observadoAte: DiaCivil;
	/** A frase da tela. Sempre rotulada como correlação. */
	explicacao: string;
}

function diasEntre(de: DiaCivil, ate: DiaCivil): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / dia);
}

function somarDias(dia: DiaCivil, n: number): DiaCivil {
	const d = new Date(`${dia}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/**
 * Liga os eventos da cliente à oportunidade que os precedeu.
 *
 * **Depois da mensagem, dentro da janela.** Evento anterior ao envio não conta —
 * é o erro que faria toda mensagem parecer eficaz, porque a cliente que já
 * tinha horário marcado sempre "converte".
 */
export function atribuir(
	o: OportunidadeParaAtribuir,
	eventos: readonly EventoDaCliente[],
): Desfecho | null {
	if (o.enviadaEm === null) return null;

	const observadoAte = somarDias(o.enviadaEm, JANELA_DE_ATRIBUICAO_DIAS);
	const dela = eventos.filter(
		(e) =>
			e.clientId === o.clientId &&
			diasEntre(o.enviadaEm as DiaCivil, e.dia) >= 0 &&
			e.dia <= observadoAte,
	);

	const respondeu = dela.some((e) => e.tipo === "reply");
	const marcou = dela.some((e) => e.tipo === "booking");
	const compareceu = dela.some((e) => e.tipo === "attendance");
	const compradoCents = dela
		.filter((e) => e.tipo === "purchase")
		.reduce((s, e) => s + e.valorCents, 0);

	return {
		opportunityId: o.id,
		respondeu,
		marcou,
		compareceu,
		compradoCents,
		observadoAte,
		explicacao: explicar({ respondeu, marcou, compareceu, compradoCents }),
	};
}

function explicar(d: {
	respondeu: boolean;
	marcou: boolean;
	compareceu: boolean;
	compradoCents: number;
}): string {
	if (!d.respondeu && !d.marcou && !d.compareceu && d.compradoCents === 0) {
		return "Sem retorno na janela de 30 dias.";
	}

	const partes: string[] = [];
	if (d.respondeu) partes.push("respondeu");
	if (d.marcou) partes.push("marcou");
	if (d.compareceu) partes.push("veio");
	if (d.compradoCents > 0) {
		partes.push(
			`comprou ${(d.compradoCents / 100).toLocaleString("pt-BR", {
				style: "currency",
				currency: "BRL",
			})}`,
		);
	}

	/**
	 * "depois da mensagem", não "por causa da mensagem". A cliente pode ter
	 * voltado sozinha, e o produto não mente sobre isso.
	 */
	return `Depois da mensagem: ${partes.join(", ")}.`;
}

/**
 * O que conta como conversão para alimentar a probabilidade.
 *
 * **Marcou ou comprou.** Resposta não entra: "obrigada, depois eu vejo" é uma
 * resposta, e contá-la faria a taxa subir sem que nada tivesse acontecido.
 */
export function converteu(d: Desfecho): boolean {
	return d.marcou || d.compradoCents > 0;
}

export interface AprendizadoPorEspecie {
	especie: EspecieDeOportunidade;
	enviadas: number;
	converteram: number;
	receitaCents: number;
	explicacao: string;
}

/**
 * O que a clínica aprendeu, por tipo.
 *
 * É o que entra em `probabilidade()` na varredura seguinte, e é o que a tela
 * mostra quando a dona pergunta se o motor está funcionando.
 */
export function aprendizado(
	desfechos: ReadonlyArray<{ especie: EspecieDeOportunidade; desfecho: Desfecho }>,
): AprendizadoPorEspecie[] {
	const porEspecie = new Map<EspecieDeOportunidade, { n: number; c: number; r: number }>();

	for (const { especie, desfecho } of desfechos) {
		const atual = porEspecie.get(especie) ?? { n: 0, c: 0, r: 0 };
		atual.n += 1;
		if (converteu(desfecho)) atual.c += 1;
		atual.r += desfecho.compradoCents;
		porEspecie.set(especie, atual);
	}

	return [...porEspecie.entries()].map(([especie, v]) => ({
		especie,
		enviadas: v.n,
		converteram: v.c,
		receitaCents: v.r,
		explicacao:
			`${v.c} de ${v.n} viraram retorno` +
			(v.r > 0
				? `, ${(v.r / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em vendas.`
				: "."),
	}));
}
