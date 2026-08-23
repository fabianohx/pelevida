import { describe, expect, it } from "vitest";
import {
	type ContaPrevista,
	conciliar,
	type FechamentoDoDia,
	fraseDaProjecao,
	primeiroDiaNegativo,
	projetar,
} from "./caixa";

const DIA = new Date("2026-09-01T00:00:00Z");

const fechamento = (over: Partial<FechamentoDoDia> = {}): FechamentoDoDia => ({
	dia: DIA,
	recebidoBrutoCents: 500000,
	taxasCents: 19000,
	recebidoLiquidoCents: 481000,
	pagoCents: 100000,
	saldoCents: 381000,
	...over,
});

describe("a conciliação do dia", () => {
	it("bate quando o líquido é igual às vendas", () => {
		const c = conciliar(fechamento(), 481000);
		expect(c.bate).toBe(true);
		expect(c.diferencaCents).toBe(0);
	});

	it("a explicação mostra a conta, sempre", () => {
		/**
		 * `PRODUCT.md`: todo número mostra a conta. Um "entrou R$ 4.810" sem
		 * dizer de onde é um número que ninguém confere.
		 */
		const c = conciliar(fechamento(), 481000);
		expect(c.explicacao).toMatch(/R\$\s?5\.000,00 recebidos menos R\$\s?190,00 de taxa/);
	});

	it("sobra no financeiro aponta lançamento sem venda", () => {
		/** As duas causas exigem ações opostas, então a frase diz o lado. */
		const c = conciliar(fechamento(), 400000);
		expect(c.bate).toBe(false);
		expect(c.explicacao).toMatch(/lançamento sem venda/);
	});

	it("sobra nas vendas aponta venda sem lançamento", () => {
		const c = conciliar(fechamento(), 500000);
		expect(c.explicacao).toMatch(/venda sem lançamento/);
	});

	it("a diferença tem sinal, para quem for investigar", () => {
		expect(conciliar(fechamento(), 400000).diferencaCents).toBe(81000);
		expect(conciliar(fechamento(), 500000).diferencaCents).toBe(-19000);
	});
});

describe("a projeção", () => {
	const conta = (over: Partial<ContaPrevista> = {}): ContaPrevista => ({
		direcao: "receivable",
		valorCents: 100000,
		taxaCents: 0,
		venceEm: DIA,
		...over,
	});

	it("distribui as contas nos dias em que vencem", () => {
		const p = projetar([conta(), conta({ venceEm: new Date("2026-09-03T00:00:00Z") })], DIA, 5);
		expect(p[0]?.entradasCents).toBe(100000);
		expect(p[1]?.entradasCents).toBe(0);
		expect(p[2]?.entradasCents).toBe(100000);
	});

	it("a entrada entra líquida, porque é o que cai na conta", () => {
		const p = projetar([conta({ taxaCents: 3800 })], DIA, 1);
		expect(p[0]?.entradasCents).toBe(96200);
	});

	it("saída não tem taxa descontada", () => {
		const p = projetar([conta({ direcao: "payable", valorCents: 50000, taxaCents: 0 })], DIA, 1);
		expect(p[0]?.saidasCents).toBe(50000);
	});

	it("o acumulado soma dia a dia", () => {
		const p = projetar(
			[
				conta({ valorCents: 30000 }),
				conta({ direcao: "payable", valorCents: 10000, venceEm: new Date("2026-09-02T00:00:00Z") }),
			],
			DIA,
			3,
		);
		expect(p.map((d) => d.acumuladoCents)).toEqual([30000, 20000, 20000]);
	});

	it("o saldo inicial entra no acumulado", () => {
		const p = projetar([], DIA, 2, 100000);
		expect(p[0]?.acumuladoCents).toBe(100000);
	});

	it("conta fora da janela é ignorada, não empurrada para a borda", () => {
		/**
		 * Empurrar para o último dia inventaria uma entrada num dia em que ela
		 * não acontece, e a projeção mentiria justamente na ponta.
		 */
		const p = projetar([conta({ venceEm: new Date("2026-12-01T00:00:00Z") })], DIA, 5);
		expect(p.reduce((s, d) => s + d.entradasCents, 0)).toBe(0);
	});

	it("a janela tem exatamente os dias pedidos", () => {
		expect(projetar([], DIA, 30)).toHaveLength(30);
	});
});

describe("o dia em que o caixa vira", () => {
	const conta = (over: Partial<ContaPrevista>): ContaPrevista => ({
		direcao: "payable",
		valorCents: 100000,
		taxaCents: 0,
		venceEm: DIA,
		...over,
	});

	it("acha o primeiro dia negativo", () => {
		/**
		 * É o único número da projeção que muda uma decisão: saber que vira no
		 * dia 3 é diferente de olhar trinta linhas e concluir o mesmo três
		 * minutos depois.
		 */
		const p = projetar(
			[conta({ venceEm: new Date("2026-09-03T00:00:00Z"), valorCents: 200000 })],
			DIA,
			5,
			150000,
		);
		expect(primeiroDiaNegativo(p)?.dia).toBe("2026-09-03");
	});

	it("caixa que nunca vira devolve nulo", () => {
		expect(primeiroDiaNegativo(projetar([], DIA, 5, 1000))).toBeNull();
	});

	it("a frase avisa o dia, com a conta antes", () => {
		const p = projetar(
			[conta({ venceEm: new Date("2026-09-02T00:00:00Z"), valorCents: 200000 })],
			DIA,
			3,
		);
		const f = fraseDaProjecao(p);
		expect(f).toMatch(/a receber menos/);
		expect(f).toMatch(/negativo em 02\/09\/2026/);
	});

	it("sem virada, a frase é só a conta", () => {
		const f = fraseDaProjecao(projetar([], DIA, 3, 5000));
		expect(f).not.toMatch(/negativo/);
	});

	it("projeção vazia não inventa frase", () => {
		expect(fraseDaProjecao([])).toBe("Nada previsto.");
	});
});
