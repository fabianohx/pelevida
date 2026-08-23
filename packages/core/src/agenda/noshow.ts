import type { SituacaoDoAgendamento } from "./concluir";

/**
 * A taxa de furo.
 *
 * Quantas vezes a cliente marcou e não veio, sobre quantas vezes marcou algo
 * que **já se resolveu**. Entra no motor como sinal de confiabilidade: uma
 * cliente que furou metade dos horários não recebe o mesmo convite que uma que
 * nunca furou, e é o que decide se vale abrir a agenda para ela sem sinal.
 *
 * A conta é a do protótipo (`scripts/risco_queda.py`), reproduzida linha por
 * linha contra o export real do Belle. Melhoria vem em outro commit — a
 * paridade é o que permite trocar o motor sem mudar o resultado no mesmo dia.
 */

/**
 * O vocabulário do Belle, que é o vocabulário do histórico importado.
 *
 * `Desmarcado` é a cliente desmarcando; `Cancelado` é a clínica. O protótipo
 * conta os dois como furo, e isto é reprodução, não concordância — ver a nota
 * em `MOTIVOS_DE_FURO`.
 */
export type SituacaoDoBelle =
	| "Atendido"
	| "Desmarcado"
	| "Cancelado"
	| "Falhou"
	| "Confirmado"
	| "Marcado";

/**
 * O que entra na conta.
 *
 * `Confirmado` e `Marcado` ficam **de fora do denominador**: são horários que
 * ainda vão acontecer. Contá-los como oportunidade de furar puniria quem tem
 * agenda cheia à frente — quanto mais marcado, pior a taxa, o que é o oposto
 * do que o número deveria dizer.
 */
export const SITUACOES_RESOLVIDAS: readonly SituacaoDoBelle[] = [
	"Atendido",
	"Desmarcado",
	"Cancelado",
	"Falhou",
];

/**
 * O que conta como furo: tudo que se resolveu sem a cliente ser atendida.
 *
 * **`Desmarcado` entra, e é discutível.** Quem desmarca com uma semana de
 * antecedência liberou o horário e não é o mesmo caso de quem não apareceu.
 * Fica assim porque a régua tem que reproduzir o protótipo primeiro; separar
 * "desmarcou com aviso" de "não apareceu" é melhoria, e melhoria nunca no
 * mesmo commit da paridade.
 */
export const MOTIVOS_DE_FURO: readonly SituacaoDoBelle[] = ["Desmarcado", "Cancelado", "Falhou"];

export interface ContagemPorSituacao {
	[situacao: string]: number;
}

export interface TaxaDeFuro {
	/** Horários já resolvidos. Denominador. */
	agendou: number;
	/** Resolvidos sem atendimento. Numerador. */
	furou: number;
	/**
	 * `null` quando não há histórico resolvido.
	 *
	 * **Não é zero.** Zero diz "nunca furou", e quem nunca marcou nada não
	 * mereceu esse elogio — tratar desconhecido como perfeito é como uma
	 * cliente nova recebe a confiança de uma cliente antiga.
	 */
	taxa: number | null;
}

export function taxaDeFuro(contagem: ContagemPorSituacao): TaxaDeFuro {
	let agendou = 0;
	let furou = 0;

	for (const situacao of SITUACOES_RESOLVIDAS) {
		const n = contagem[situacao] ?? 0;
		agendou += n;
		if (MOTIVOS_DE_FURO.includes(situacao)) furou += n;
	}

	return { agendou, furou, taxa: agendou > 0 ? furou / agendou : null };
}

/**
 * A mesma conta a partir das situações do Pelevia.
 *
 * O histórico importado fala Belle; o que o sistema grava daqui em diante fala
 * isto. Uma tradução só, num lugar só — duas tabelas de-para divergem, e a que
 * diverge é sempre a que ninguém está lendo.
 */
export const DO_PELEVIA_PARA_O_BELLE: Record<SituacaoDoAgendamento, SituacaoDoBelle> = {
	attended: "Atendido",
	no_show: "Falhou",
	cancelled: "Cancelado",
	rescheduled: "Desmarcado",
	confirmed: "Confirmado",
	scheduled: "Marcado",
};

export function taxaDeFuroDoHistorico(situacoes: readonly SituacaoDoAgendamento[]): TaxaDeFuro {
	const contagem: ContagemPorSituacao = {};
	for (const s of situacoes) {
		const belle = DO_PELEVIA_PARA_O_BELLE[s];
		contagem[belle] = (contagem[belle] ?? 0) + 1;
	}
	return taxaDeFuro(contagem);
}

/**
 * Quantos horários resolvidos são poucos demais para a taxa significar algo.
 *
 * Uma cliente que marcou uma vez e desmarcou tem taxa 1,00 — cem por cento de
 * furo — e não é uma cliente que furou tudo, é uma cliente que a clínica ainda
 * não conhece. Tratar as duas igual é como uma cliente nova perde o horário
 * bom por causa de um imprevisto.
 */
export const MINIMO_PARA_CONFIAR = 3;

export function taxaConfiavel(t: TaxaDeFuro): boolean {
	return t.taxa !== null && t.agendou >= MINIMO_PARA_CONFIAR;
}

/** A frase da tela. Sempre mostra a conta, nunca só o percentual. */
export function fraseDaTaxa(t: TaxaDeFuro): string {
	if (t.taxa === null) return "Sem histórico de agendamento.";
	const pct = Math.round(t.taxa * 100);
	const base = `${t.furou} de ${t.agendou} ${t.agendou === 1 ? "horário" : "horários"} (${pct}%)`;
	return taxaConfiavel(t) ? base : `${base} — histórico curto demais para concluir`;
}
