/**
 * Os serviços que uma clínica nova recebe de partida.
 *
 * Uma clínica que abre a conta e vê um catálogo vazio precisa cadastrar
 * quarenta serviços antes de a primeira tela fazer sentido. Ela desiste — e
 * desiste no dia em que estava mais disposta.
 *
 * O intervalo de retorno é a parte delicada: é ele que o motor usa para saber
 * quando alguém está atrasada. Um número errado gera mensagem na hora errada, e
 * mensagem na hora errada é o que ensina a cliente a ignorar a clínica. Por
 * isso **tudo entra marcado para revisão**: `interval_source = "market"` diz
 * que o número é uma média de mercado, não uma decisão desta clínica, e a tela
 * pede a confirmação antes de o motor usar.
 */

import type { FonteDoIntervalo } from "../engine/ciclo-clinico";

export interface ServicoDePartida {
	nome: string;
	duracaoMinutos: number;
	/** Dias até o retorno. Nulo quando o procedimento não tem ciclo. */
	intervaloDeRetornoDias: number | null;
	fonteDoIntervalo: FonteDoIntervalo;
	privacidade: "public" | "sensitive";
	categoria: string;
}

/**
 * O catálogo, com o motivo de cada intervalo.
 *
 * `clinical` é biologia do procedimento — a toxina perde efeito em três a
 * quatro meses, e isso não muda de clínica para clínica. `market` é hábito de
 * mercado, e muda. A distinção existe porque a revisão da clínica deve mexer no
 * segundo e quase nunca no primeiro.
 */
export const SERVICOS_DE_PARTIDA: readonly ServicoDePartida[] = [
	// ── injetáveis: ciclo clínico, previsível ──
	{
		nome: "Toxina botulínica",
		duracaoMinutos: 45,
		intervaloDeRetornoDias: 120,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Injetáveis",
	},
	{
		nome: "Preenchimento com ácido hialurônico",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 365,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Injetáveis",
	},
	{
		nome: "Bioestimulador de colágeno",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 240,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Injetáveis",
	},
	{
		nome: "Skinbooster",
		duracaoMinutos: 45,
		intervaloDeRetornoDias: 180,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Injetáveis",
	},

	// ── energia: protocolo em sessões ──
	{
		nome: "Laser de rejuvenescimento",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 30,
		fonteDoIntervalo: "clinical",
		privacidade: "public",
		categoria: "Energia",
	},
	{
		nome: "Depilação a laser",
		duracaoMinutos: 45,
		intervaloDeRetornoDias: 45,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Energia",
	},
	{
		nome: "Radiofrequência",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 21,
		fonteDoIntervalo: "market",
		privacidade: "public",
		categoria: "Energia",
	},
	{
		nome: "Ultrassom microfocado",
		duracaoMinutos: 90,
		intervaloDeRetornoDias: 365,
		fonteDoIntervalo: "clinical",
		privacidade: "public",
		categoria: "Energia",
	},

	// ── pele: hábito, e é onde a revisão importa ──
	{
		nome: "Limpeza de pele",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 30,
		fonteDoIntervalo: "market",
		privacidade: "public",
		categoria: "Pele",
	},
	{
		nome: "Peeling químico",
		duracaoMinutos: 45,
		intervaloDeRetornoDias: 30,
		fonteDoIntervalo: "clinical",
		privacidade: "public",
		categoria: "Pele",
	},
	{
		nome: "Microagulhamento",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 30,
		fonteDoIntervalo: "clinical",
		privacidade: "public",
		categoria: "Pele",
	},

	// ── corporal ──
	{
		nome: "Drenagem linfática",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 7,
		fonteDoIntervalo: "market",
		privacidade: "public",
		categoria: "Corporal",
	},
	{
		nome: "Massagem modeladora",
		duracaoMinutos: 60,
		intervaloDeRetornoDias: 7,
		fonteDoIntervalo: "market",
		privacidade: "public",
		categoria: "Corporal",
	},
	{
		nome: "Criolipólise",
		duracaoMinutos: 90,
		intervaloDeRetornoDias: 60,
		fonteDoIntervalo: "clinical",
		privacidade: "sensitive",
		categoria: "Corporal",
	},

	// ── sem ciclo: o motor não cobra retorno ──
	{
		nome: "Avaliação",
		duracaoMinutos: 30,
		intervaloDeRetornoDias: null,
		fonteDoIntervalo: "clinic",
		privacidade: "public",
		categoria: "Consulta",
	},
	{
		nome: "Retorno de avaliação",
		duracaoMinutos: 20,
		intervaloDeRetornoDias: null,
		fonteDoIntervalo: "clinic",
		privacidade: "public",
		categoria: "Consulta",
	},
];

/**
 * O que precisa de revisão da clínica antes de o motor confiar.
 *
 * Tudo que não veio da clínica. A régua é simples de propósito: qualquer coisa
 * que o sistema chutou é chute até alguém olhar, e a tela mostra quantos ainda
 * faltam.
 */
export function precisaDeRevisao(s: ServicoDePartida): boolean {
	return s.fonteDoIntervalo !== "clinic";
}

export function quantosParaRevisar(servicos: readonly ServicoDePartida[]): number {
	return servicos.filter(precisaDeRevisao).length;
}

/**
 * A frase que explica o intervalo, para a tela de revisão.
 *
 * Sem ela a clínica vê "120 dias" e não sabe se pode mudar. Com ela, sabe o que
 * está mexendo — e o que é melhor não mexer.
 */
export function origemDoIntervalo(s: ServicoDePartida): string {
	if (s.intervaloDeRetornoDias === null) return "Sem ciclo de retorno: o motor não cobra volta.";
	if (s.fonteDoIntervalo === "clinical") {
		return `${s.intervaloDeRetornoDias} dias pelo próprio procedimento. Muda pouco de clínica para clínica.`;
	}
	if (s.fonteDoIntervalo === "market") {
		return `${s.intervaloDeRetornoDias} dias por hábito de mercado. É o número que mais vale ajustar.`;
	}
	return `${s.intervaloDeRetornoDias} dias, definido por esta clínica.`;
}
