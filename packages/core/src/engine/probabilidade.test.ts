import { describe, expect, it } from "vitest";
import type { EspecieDeOportunidade } from "./detectores";
import {
	fraseDaProbabilidade,
	ordenarPorValorEsperado,
	PESO_DO_PRIOR,
	PRIOR_DA_INDUSTRIA,
	pontuar,
	probabilidade,
} from "./probabilidade";

const ESPECIES = Object.keys(PRIOR_DA_INDUSTRIA) as EspecieDeOportunidade[];

describe("partida a frio", () => {
	it("sem dado local, devolve o prior da indústria", () => {
		/** O critério da tarefa: nunca NaN, nunca zero por falta de dado. */
		for (const e of ESPECIES) {
			expect(probabilidade(e)).toBe(PRIOR_DA_INDUSTRIA[e]);
		}
	});

	it("com zero envios, também devolve o prior", () => {
		for (const e of ESPECIES) {
			expect(probabilidade(e, { especie: e, enviadas: 0, converteram: 0 })).toBe(
				PRIOR_DA_INDUSTRIA[e],
			);
		}
	});

	it("nunca é NaN, nem zero, nem acima de um", () => {
		/**
		 * `NaN` atravessa a conta inteira e chega na tela como "R$ NaN em risco";
		 * zero faz o motor não sugerir nada e a clínica concluir que o produto
		 * não funciona.
		 */
		const casos = [
			undefined,
			{ enviadas: 0, converteram: 0 },
			{ enviadas: 1, converteram: 0 },
			{ enviadas: 1000, converteram: 0 },
			{ enviadas: 1000, converteram: 1000 },
		];
		for (const e of ESPECIES) {
			for (const c of casos) {
				const p = probabilidade(e, c && { especie: e, ...c });
				expect(Number.isFinite(p)).toBe(true);
				expect(p).toBeGreaterThan(0);
				expect(p).toBeLessThanOrEqual(1);
			}
		}
	});

	it("todo prior está entre zero e um", () => {
		for (const e of ESPECIES) {
			expect(PRIOR_DA_INDUSTRIA[e]).toBeGreaterThan(0);
			expect(PRIOR_DA_INDUSTRIA[e]).toBeLessThan(1);
		}
	});

	it("toda espécie de oportunidade tem prior", () => {
		/**
		 * Uma espécie nova sem prior devolveria `undefined` e a conta viraria
		 * `NaN` — silenciosamente, porque `NaN` não lança.
		 */
		const especies: EspecieDeOportunidade[] = [
			"return_due",
			"lapsed",
			"first_visit_risk",
			"idle_credit",
			"plan_expiring",
			"birthday",
			"post_procedure",
			"schedule_gap",
		];
		for (const e of especies) expect(PRIOR_DA_INDUSTRIA[e]).toBeTruthy();
	});
});

describe("a mistura com o dado local", () => {
	const e: EspecieDeOportunidade = "lapsed";
	const prior = PRIOR_DA_INDUSTRIA.lapsed;

	it("pouca evidência local mexe pouco", () => {
		/** Três respostas de sorte não podem virar uma taxa de 100%. */
		const p = probabilidade(e, { especie: e, enviadas: 3, converteram: 3 });
		expect(p).toBeGreaterThan(prior);
		expect(p).toBeLessThan(prior + 0.15);
	});

	it("muita evidência local domina o prior", () => {
		const p = probabilidade(e, { especie: e, enviadas: 3000, converteram: 1500 });
		expect(p).toBeGreaterThan(0.45);
		expect(p).toBeLessThan(0.51);
	});

	it("no peso do prior, o resultado fica no meio do caminho", () => {
		/** É a definição do peso: tantas observações locais quanto o palpite vale. */
		const p = probabilidade(e, { especie: e, enviadas: PESO_DO_PRIOR, converteram: PESO_DO_PRIOR });
		expect(p).toBeCloseTo((1 + prior) / 2, 6);
	});

	it("zero conversão em muitos envios puxa para baixo sem chegar a zero", () => {
		const p = probabilidade(e, { especie: e, enviadas: 500, converteram: 0 });
		expect(p).toBeLessThan(0.03);
		expect(p).toBeGreaterThan(0);
	});

	it("dado incoerente cai para o prior, em vez de vazar uma taxa acima de um", () => {
		/** "112% de chance" na tela é pior que um palpite de mercado. */
		expect(probabilidade(e, { especie: e, enviadas: 10, converteram: 50 })).toBe(prior);
		expect(probabilidade(e, { especie: e, enviadas: 10, converteram: -1 })).toBe(prior);
	});
});

describe("o valor esperado ordena a fila", () => {
	const oportunidade = (especie: EspecieDeOportunidade, valorCents: number, clientId = "c1") => ({
		especie,
		clientId,
		valorCents,
		explicacao: "",
	});

	it("valor alto com chance baixa perde para valor baixo com chance alta", () => {
		/**
		 * Ordenar por valor bruto colocaria R$ 3.000 a 8% na frente de R$ 800 a
		 * 40% — e a segunda traz mais dinheiro.
		 */
		const caro = pontuar(oportunidade("birthday", 300_000));
		const provavel = pontuar(oportunidade("plan_expiring", 80_000));

		expect(caro.valorEsperadoCents).toBeLessThan(provavel.valorEsperadoCents);
		expect(ordenarPorValorEsperado([caro, provavel])[0]).toBe(provavel);
	});

	it("empate no esperado cai no valor bruto", () => {
		/** Bilhete maior dá mais margem para negociar. */
		const a = { ...pontuar(oportunidade("lapsed", 100_000, "a")), valorEsperadoCents: 10_000 };
		const b = { ...pontuar(oportunidade("lapsed", 200_000, "b")), valorEsperadoCents: 10_000 };
		expect(ordenarPorValorEsperado([a, b])[0]?.clientId).toBe("b");
	});

	it("oportunidade sem valor tem esperado zero, e não some da lista", () => {
		/** Pós-procedimento não é venda; continua sendo trabalho a fazer. */
		const p = pontuar(oportunidade("post_procedure", 0));
		expect(p.valorEsperadoCents).toBe(0);
		expect(p.probabilidade).toBeGreaterThan(0);
	});
});

describe("a frase", () => {
	it("diz que é estimativa, sempre", () => {
		/** `PRODUCT.md` proíbe apresentar previsão como fato. */
		const p = pontuar({ especie: "lapsed", clientId: "c1", valorCents: 1000, explicacao: "" });
		expect(fraseDaProbabilidade(p)).toMatch(/estimada/);
	});

	it("diz de onde veio o número", () => {
		/**
		 * A clínica que não sabe se está vendo média de mercado ou o próprio
		 * histórico não consegue julgar o palpite.
		 */
		const semDado = pontuar({
			especie: "lapsed",
			clientId: "c1",
			valorCents: 1000,
			explicacao: "",
		});
		const comDado = pontuar(
			{ especie: "lapsed", clientId: "c1", valorCents: 1000, explicacao: "" },
			{ especie: "lapsed", enviadas: 200, converteram: 40 },
		);

		expect(fraseDaProbabilidade(semDado)).toMatch(/sem histórico da clínica/);
		expect(fraseDaProbabilidade(comDado)).toMatch(/histórico da clínica/);
		expect(fraseDaProbabilidade(comDado)).not.toMatch(/sem histórico/);
	});
});

describe("uma clínica não treina a outra", () => {
	it("a estatística é um parâmetro, não um estado do módulo", () => {
		/**
		 * O critério pede que `LocalStats` seja lida dentro de `withTenant`. A
		 * garantia começa aqui: não existe cache, singleton nem acumulador no
		 * módulo — a mesma chamada com estatísticas diferentes devolve resultados
		 * diferentes, e nada persiste entre elas.
		 */
		const clinicaA = probabilidade("lapsed", {
			especie: "lapsed",
			enviadas: 1000,
			converteram: 900,
		});
		const clinicaB = probabilidade("lapsed", { especie: "lapsed", enviadas: 0, converteram: 0 });
		const clinicaAdeNovo = probabilidade("lapsed", {
			especie: "lapsed",
			enviadas: 1000,
			converteram: 900,
		});

		expect(clinicaB).toBe(PRIOR_DA_INDUSTRIA.lapsed);
		expect(clinicaA).toBe(clinicaAdeNovo);
		expect(clinicaA).not.toBe(clinicaB);
	});
});
