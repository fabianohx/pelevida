import { describe, expect, it } from "vitest";
import type { EspecieDeOportunidade } from "./detectores";
import type { VeredictoDoGuardaCorpo } from "./guarda-corpo";
import type { ItemDaFila } from "./revisor";
import {
	APROVACOES_PARA_SUGERIR,
	autonomiaDe,
	avaliarAutonomia,
	CONFIGURACAO_INICIAL,
	type ConfiguracaoDeAutonomia,
	fraseDoExcedente,
	type ItemAvaliado,
	REJEICOES_PARA_REBAIXAR,
	rotear,
	TETO_DO_RADAR,
} from "./roteamento";

const item = (id: string, especie: EspecieDeOportunidade = "lapsed"): ItemDaFila => ({
	id,
	especie,
	clientId: `cli-${id}`,
	valorCents: 100_00,
	explicacao: "",
	probabilidade: 0.3,
	valorEsperadoCents: 30_00,
	baseadoEmDadoLocal: false,
});

const passou: VeredictoDoGuardaCorpo = { veredicto: "pass", regras: [], problemas: [], motivo: "" };
const bloqueou: VeredictoDoGuardaCorpo = {
	veredicto: "block",
	regras: [],
	problemas: [],
	motivo: "Promete resultado.",
};
const adiou: VeredictoDoGuardaCorpo = {
	veredicto: "defer",
	regras: [],
	problemas: [],
	motivo: "Fora do horário.",
};
const redirecionou: VeredictoDoGuardaCorpo = {
	veredicto: "reroute",
	regras: [],
	problemas: [],
	motivo: "Dinheiro precisa de gente.",
};

const avaliada = (i: ItemDaFila, v = passou): ItemAvaliado => ({ item: i, veredicto: v });

const tudoLigado: ConfiguracaoDeAutonomia = {
	autopilotLigado: true,
	porEspecie: { lapsed: "auto", idle_credit: "auto", plan_expiring: "auto", birthday: "auto" },
};

describe("toda clínica nasce com o automático desligado", () => {
	it("a configuração inicial não tem piloto automático", () => {
		expect(CONFIGURACAO_INICIAL.autopilotLigado).toBe(false);
	});

	it("com ele desligado, tudo vai para o Radar", () => {
		const r = rotear([avaliada(item("a"))], CONFIGURACAO_INICIAL);
		expect(r.autopilot).toEqual([]);
		expect(r.radar).toHaveLength(1);
	});
});

describe("dinheiro nunca chega a automático", () => {
	it("crédito parado e plano vencendo continuam manuais mesmo configurados como auto", () => {
		/** Não é que a clínica não possa mudar: é que não há o que mudar. */
		for (const e of ["idle_credit", "plan_expiring"] as EspecieDeOportunidade[]) {
			expect(autonomiaDe(e, tudoLigado)).toBe("manual");
		}
	});

	it("espécie comum com auto ligado é automática", () => {
		expect(autonomiaDe("lapsed", tudoLigado)).toBe("auto");
	});

	it("o roteamento manda dinheiro para o Radar mesmo com tudo ligado", () => {
		const r = rotear([avaliada(item("a", "idle_credit"))], tudoLigado);
		expect(r.autopilot).toEqual([]);
		expect(r.radar).toHaveLength(1);
	});

	it("redirecionamento do guarda-corpo ganha da configuração", () => {
		const r = rotear([avaliada(item("a", "lapsed"), redirecionou)], tudoLigado);
		expect(r.radar).toHaveLength(1);
		expect(r.radar[0]?.motivo).toMatch(/Dinheiro precisa de gente/);
	});
});

describe("o teto de cinco", () => {
	it("12 oportunidades viram 5 mostradas e 7 retidas", () => {
		/** O critério, literal. */
		const doze = Array.from({ length: 12 }, (_, i) => avaliada(item(`i${i}`)));
		const r = rotear(doze, CONFIGURACAO_INICIAL);

		expect(r.radar).toHaveLength(5);
		expect(r.retidas).toHaveLength(7);
	});

	it("a retida sabe que posição teria", () => {
		/** É o que diz se cinco é pouco para esta clínica. */
		const doze = Array.from({ length: 12 }, (_, i) => avaliada(item(`i${i}`)));
		const r = rotear(doze, CONFIGURACAO_INICIAL);
		expect(r.retidas[0]?.posicao).toBe(6);
		expect(r.retidas[6]?.posicao).toBe(12);
	});

	it("retida não é descartada", () => {
		const doze = Array.from({ length: 12 }, (_, i) => avaliada(item(`i${i}`)));
		const r = rotear(doze, CONFIGURACAO_INICIAL);
		const ids = [...r.radar.map((x) => x.item.id), ...r.retidas.map((x) => x.item.id)];
		expect(new Set(ids).size).toBe(12);
	});

	it("o teto é da plataforma, não de cada espécie", () => {
		/** Quatro agentes com teto próprio dariam vinte cards — uma caixa de entrada. */
		const misturadas: ItemAvaliado[] = [
			...Array.from({ length: 4 }, (_, i) => avaliada(item(`a${i}`, "lapsed"))),
			...Array.from({ length: 4 }, (_, i) => avaliada(item(`b${i}`, "birthday"))),
		];
		expect(rotear(misturadas, CONFIGURACAO_INICIAL).radar).toHaveLength(TETO_DO_RADAR);
	});

	it("o guarda-corpo decide antes do teto", () => {
		/**
		 * Uma bloqueada ocupando um dos cinco lugares tiraria o lugar de uma boa.
		 * O teto existe para escolher entre boas.
		 */
		const lista: ItemAvaliado[] = [
			avaliada(item("ruim1"), bloqueou),
			avaliada(item("ruim2"), bloqueou),
			...Array.from({ length: 5 }, (_, i) => avaliada(item(`boa${i}`))),
		];
		const r = rotear(lista, CONFIGURACAO_INICIAL);
		expect(r.radar).toHaveLength(5);
		expect(r.retidas).toHaveLength(0);
		expect(r.bloqueadas).toHaveLength(2);
	});

	it("a frase do excedente conta quantas ficaram", () => {
		const doze = Array.from({ length: 12 }, (_, i) => avaliada(item(`i${i}`)));
		expect(fraseDoExcedente(rotear(doze, CONFIGURACAO_INICIAL).retidas)).toMatch(
			/7 oportunidades retidas/,
		);
	});

	it("sem excedente, sem frase", () => {
		expect(fraseDoExcedente([])).toBe("");
	});
});

describe("bloqueada e adiada não viram card", () => {
	it("bloqueada sai da fila e leva o motivo", () => {
		const r = rotear([avaliada(item("a"), bloqueou)], CONFIGURACAO_INICIAL);
		expect(r.radar).toEqual([]);
		expect(r.bloqueadas[0]?.motivo).toBe("Promete resultado.");
	});

	it("adiada fica retida para depois, não descartada", () => {
		const r = rotear([avaliada(item("a"), adiou)], CONFIGURACAO_INICIAL);
		expect(r.adiadas).toHaveLength(1);
		expect(r.adiadas[0]?.destino).toBe("held");
	});
});

describe("promoção e rebaixamento", () => {
	it("promoção é sugerida, nunca aplicada", () => {
		/**
		 * Um sistema que liga o automático sozinho um dia manda uma mensagem que
		 * a dona nunca aprovou, e essa é a última vez que ela confia no produto.
		 */
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: APROVACOES_PARA_SUGERIR,
			rejeitadasSeguidas: 0,
			autonomiaAtual: "approve",
		});
		expect(m.tipo).toBe("sugerir_promocao");
	});

	it("abaixo do limite, não sugere nada", () => {
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: APROVACOES_PARA_SUGERIR - 1,
			rejeitadasSeguidas: 0,
			autonomiaAtual: "approve",
		});
		expect(m.tipo).toBe("nada");
	});

	it("rebaixamento é automático e imediato", () => {
		/** Ligar sozinho custa a confiança; desligar sozinho custa uma aprovação. */
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: 0,
			rejeitadasSeguidas: REJEICOES_PARA_REBAIXAR,
			autonomiaAtual: "auto",
		});
		expect(m.tipo).toBe("rebaixar");
		expect(m.tipo === "rebaixar" && m.para).toBe("approve");
	});

	it("rebaixar de approve vai para manual", () => {
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: 0,
			rejeitadasSeguidas: 5,
			autonomiaAtual: "approve",
		});
		expect(m.tipo === "rebaixar" && m.para).toBe("manual");
	});

	it("rejeição ganha de aprovação quando as duas contam", () => {
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: 100,
			rejeitadasSeguidas: REJEICOES_PARA_REBAIXAR,
			autonomiaAtual: "auto",
		});
		expect(m.tipo).toBe("rebaixar");
	});

	it("espécie permanentemente manual nunca é promovida, nem com cem aprovações", () => {
		for (const e of ["idle_credit", "plan_expiring"] as EspecieDeOportunidade[]) {
			const m = avaliarAutonomia({
				especie: e,
				aprovadasSeguidas: 1000,
				rejeitadasSeguidas: 0,
				autonomiaAtual: "manual",
			});
			expect(m.tipo).toBe("nada");
		}
	});

	it("quem já está no automático não é promovida de novo", () => {
		const m = avaliarAutonomia({
			especie: "lapsed",
			aprovadasSeguidas: 1000,
			rejeitadasSeguidas: 0,
			autonomiaAtual: "auto",
		});
		expect(m.tipo).toBe("nada");
	});
});
