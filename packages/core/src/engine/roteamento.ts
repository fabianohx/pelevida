import type { EspecieDeOportunidade } from "./detectores";
import { type Autonomia, SEMPRE_MANUAL, type VeredictoDoGuardaCorpo } from "./guarda-corpo";
import type { ItemDaFila } from "./revisor";

/**
 * Roteamento: o que sai sozinho, o que vai para o Radar, e quantos cabem.
 *
 * O teto de cinco é da **plataforma**, não de cada agente. Uma clínica com
 * quatro agentes e teto por agente teria vinte cards, e vinte cards é uma
 * caixa de entrada — que é exatamente o que o Radar não é.
 */

/**
 * Quantos cards o Radar mostra por dia.
 *
 * Cinco, porque a recepção tem uma tarde. O sexto card não é uma oportunidade a
 * mais: é o primeiro card que ninguém olha, e a partir dele os cinco primeiros
 * também deixam de ser olhados.
 */
export const TETO_DO_RADAR = 5;

/**
 * O motivo de quem foi para o Radar sem nada de especial ter acontecido.
 *
 * É constante porque **a tela precisa reconhecê-lo para não mostrá-lo**: uma
 * tarja que aparece em todos os cards dizendo sempre a mesma coisa não informa,
 * ocupa. O que vale mostrar é o motivo que difere — o do guarda-corpo mandando
 * dinheiro para aprovação humana, por exemplo.
 */
export const AGUARDANDO_APROVACAO = "Aguardando aprovação.";

export type Destino = "autopilot" | "radar" | "held" | "dropped";

export interface Roteada {
	item: ItemDaFila;
	destino: Destino;
	/** Por que foi para lá. Aparece no log e, quando útil, na tela. */
	motivo: string;
	veredicto: VeredictoDoGuardaCorpo;
}

export interface Excedente {
	item: ItemDaFila;
	/** A posição que ela teria: 6ª, 7ª… Vai para a auditoria da plataforma. */
	posicao: number;
}

export interface Roteamento {
	autopilot: Roteada[];
	radar: Roteada[];
	/** Passou no guarda-corpo, cabia no Radar, mas o teto encheu. */
	retidas: Excedente[];
	bloqueadas: Roteada[];
	adiadas: Roteada[];
}

export interface ConfiguracaoDeAutonomia {
	/** A chave-mestra da clínica. Nasce desligada. */
	autopilotLigado: boolean;
	/** Autonomia por espécie. O que não estiver aqui é `manual`. */
	porEspecie: Readonly<Partial<Record<EspecieDeOportunidade, Autonomia>>>;
}

/** Toda clínica começa assim. O piloto automático é opt-in, sempre. */
export const CONFIGURACAO_INICIAL: ConfiguracaoDeAutonomia = {
	autopilotLigado: false,
	porEspecie: {},
};

export function autonomiaDe(
	especie: EspecieDeOportunidade,
	config: ConfiguracaoDeAutonomia,
): Autonomia {
	/**
	 * Espécie permanentemente manual ignora a configuração. Não é que a clínica
	 * não possa mudar — é que não há o que mudar: a função devolve `manual`
	 * antes de olhar o que ela escolheu.
	 */
	if (SEMPRE_MANUAL.includes(especie)) return "manual";
	if (!config.autopilotLigado) return "manual";
	return config.porEspecie[especie] ?? "manual";
}

export interface ItemAvaliado {
	item: ItemDaFila;
	veredicto: VeredictoDoGuardaCorpo;
}

/**
 * Distribui a fila.
 *
 * A ordem importa: o guarda-corpo decide **antes** do teto. Uma mensagem
 * bloqueada que ocupasse um dos cinco lugares tiraria o lugar de uma boa, e o
 * teto existe para escolher entre boas.
 */
export function rotear(
	avaliadas: readonly ItemAvaliado[],
	config: ConfiguracaoDeAutonomia,
): Roteamento {
	const r: Roteamento = {
		autopilot: [],
		radar: [],
		retidas: [],
		bloqueadas: [],
		adiadas: [],
	};

	const paraORadar: Roteada[] = [];

	for (const { item, veredicto } of avaliadas) {
		if (veredicto.veredicto === "block") {
			r.bloqueadas.push({ item, destino: "dropped", motivo: veredicto.motivo, veredicto });
			continue;
		}
		if (veredicto.veredicto === "defer") {
			r.adiadas.push({ item, destino: "held", motivo: veredicto.motivo, veredicto });
			continue;
		}

		const autonomia = autonomiaDe(item.especie, config);

		/**
		 * `reroute` do guarda-corpo ganha da configuração. É o caso do dinheiro:
		 * a clínica pode ter ligado o automático, e a regra 6 diz que não sai
		 * sozinho mesmo assim.
		 */
		if (veredicto.veredicto === "reroute" || autonomia !== "auto") {
			paraORadar.push({
				item,
				destino: "radar",
				motivo: veredicto.veredicto === "reroute" ? veredicto.motivo : AGUARDANDO_APROVACAO,
				veredicto,
			});
			continue;
		}

		r.autopilot.push({
			item,
			destino: "autopilot",
			motivo: "Enviada pelo piloto automático.",
			veredicto,
		});
	}

	r.radar = paraORadar.slice(0, TETO_DO_RADAR);
	/**
	 * O excedente é **retido e registrado**, nunca descartado. A oportunidade
	 * continua valendo amanhã, e o número de vezes que o teto estourou é o que
	 * diz se cinco é pouco para esta clínica.
	 */
	r.retidas = paraORadar
		.slice(TETO_DO_RADAR)
		.map((x, i) => ({ item: x.item, posicao: TETO_DO_RADAR + i + 1 }));

	return r;
}

// ── promoção e rebaixamento ───────────────────────────────────────────

/**
 * Quantas aprovações seguidas sugerem promoção.
 *
 * Vinte, e é muito de propósito: a clínica precisa ter visto o suficiente para
 * confiar, e o motor precisa ter errado o suficiente para ela ter tido chance
 * de reprovar.
 */
export const APROVACOES_PARA_SUGERIR = 20;

/** Duas rejeições seguidas desligam. Rebaixar é barato; promover não. */
export const REJEICOES_PARA_REBAIXAR = 2;

export interface HistoricoDaEspecie {
	especie: EspecieDeOportunidade;
	aprovadasSeguidas: number;
	rejeitadasSeguidas: number;
	autonomiaAtual: Autonomia;
}

export type MudancaDeAutonomia =
	| { tipo: "sugerir_promocao"; para: Autonomia; motivo: string }
	| { tipo: "rebaixar"; para: Autonomia; motivo: string }
	| { tipo: "nada" };

/**
 * O que fazer com a autonomia de uma espécie.
 *
 * **Promoção é sugerida, nunca aplicada.** Um sistema que liga o automático
 * sozinho é um sistema que um dia manda uma mensagem que a dona nunca aprovou —
 * e a primeira vez que isso acontece é a última vez que ela confia no produto.
 *
 * **Rebaixamento é automático e imediato.** A assimetria é o ponto: o custo de
 * ligar sozinho é perder a confiança; o de desligar sozinho é uma aprovação a
 * mais por dia.
 */
export function avaliarAutonomia(h: HistoricoDaEspecie): MudancaDeAutonomia {
	if (SEMPRE_MANUAL.includes(h.especie)) return { tipo: "nada" };

	if (h.rejeitadasSeguidas >= REJEICOES_PARA_REBAIXAR && h.autonomiaAtual !== "manual") {
		return {
			tipo: "rebaixar",
			para: h.autonomiaAtual === "auto" ? "approve" : "manual",
			motivo: `${h.rejeitadasSeguidas} mensagens seguidas recusadas. Voltou a pedir aprovação.`,
		};
	}

	if (h.aprovadasSeguidas >= APROVACOES_PARA_SUGERIR && h.autonomiaAtual !== "auto") {
		const para: Autonomia = h.autonomiaAtual === "manual" ? "approve" : "auto";
		return {
			tipo: "sugerir_promocao",
			para,
			motivo: `${h.aprovadasSeguidas} mensagens seguidas aprovadas sem edição.`,
		};
	}

	return { tipo: "nada" };
}

/** A frase do excedente, para o log da plataforma. */
export function fraseDoExcedente(retidas: readonly Excedente[]): string {
	if (retidas.length === 0) return "";
	return `${retidas.length} ${
		retidas.length === 1 ? "oportunidade retida" : "oportunidades retidas"
	} pelo teto de ${TETO_DO_RADAR} cards.`;
}
