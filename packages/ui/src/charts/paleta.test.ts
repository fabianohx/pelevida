import { describe, expect, it } from "vitest";
import { COR_DE_OUTROS, corDa, MAX_SERIES, PALETA, pintar, type SerieCrua } from "./paleta";

/**
 * As duas regras que fazem a paleta funcionar: ordem fixa e cor por entidade.
 *
 * Nenhuma das duas é estilo. Ciclar cor põe duas séries idênticas no mesmo
 * gráfico; pintar por posição repinta as sobreviventes quando uma série é
 * removida, e quem comparava dois gráficos passa a comparar errado.
 */

function serie(chave: string, valores: number[]): SerieCrua {
	return { chave, rotulo: chave, valores };
}

describe("a paleta validada", () => {
	it("é exatamente as cinco, na ordem", () => {
		expect(PALETA).toEqual([
			"var(--color-chart-1)",
			"var(--color-chart-2)",
			"var(--color-chart-3)",
			"var(--color-chart-4)",
			"var(--color-chart-5)",
		]);
		expect(MAX_SERIES).toBe(5);
	});

	it("atribui na ordem de entrada", () => {
		const p = pintar([serie("a", [1]), serie("b", [2]), serie("c", [3])]);
		expect(p.map((s) => s.cor)).toEqual([PALETA[0], PALETA[1], PALETA[2]]);
	});
});

describe("a cor segue a entidade", () => {
	/**
	 * O critério. Remover a série do topo não pode repintar as de baixo — se
	 * repintar, o gráfico de hoje não é comparável com o print de ontem.
	 */
	it("remover uma série não repinta as sobreviventes", () => {
		const chaves = ["botox", "peeling", "laser"];
		const antes = chaves.map((c) => corDa(c, chaves));
		const depois = ["peeling", "laser"].map((c) => corDa(c, chaves));

		expect(depois).toEqual([antes[1], antes[2]]);
	});

	it("a mesma entidade tem a mesma cor em dois gráficos", () => {
		const chaves = ["botox", "peeling", "laser"];
		expect(corDa("laser", chaves)).toBe(corDa("laser", chaves));
	});

	it("entidade fora do conjunto vira cinza, nunca cor reciclada", () => {
		expect(corDa("desconhecida", ["a", "b"])).toBe(COR_DE_OUTROS);
	});
});

describe("nunca cicla", () => {
	/**
	 * O critério, na sua forma perigosa: com seis séries, a ingênua atribui
	 * `PALETA[5 % 5]` e o gráfico ganha duas séries vermelhas. Duas coisas que
	 * parecem uma.
	 */
	it("seis séries não geram cor repetida", () => {
		const p = pintar(["a", "b", "c", "d", "e", "f"].map((c, i) => serie(c, [10 - i])));
		const cores = p.map((s) => s.cor);

		expect(new Set(cores).size).toBe(cores.length);
		expect(cores.filter((c) => c === PALETA[0])).toHaveLength(1);
	});

	it("o excedente vira um balde cinza que diz quantos são", () => {
		const p = pintar(["a", "b", "c", "d", "e", "f", "g"].map((c, i) => serie(c, [10 - i])));

		const balde = p.at(-1);
		expect(balde?.cor).toBe(COR_DE_OUTROS);
		expect(balde?.juntou).toBe(3);
		expect(balde?.rotulo).toContain("(3)");
		expect(p).toHaveLength(MAX_SERIES);
	});

	/** O balde soma posição a posição: o total do gráfico continua certo. */
	it("o balde soma o que juntou, sem perder valor", () => {
		const p = pintar([
			serie("a", [10, 10]),
			serie("b", [9, 9]),
			serie("c", [8, 8]),
			serie("d", [7, 7]),
			serie("e", [3, 3]),
			serie("f", [2, 2]),
		]);

		expect(p.at(-1)?.valores).toEqual([5, 5]);
		const totalPintado = p.reduce((a, s) => a + (s.valores[0] ?? 0), 0);
		expect(totalPintado).toBe(39);
	});

	/** Quem entra são os maiores; a ordem das escolhidas continua a de quem chama. */
	it("mantém as maiores e preserva a ordem original", () => {
		const p = pintar([
			serie("pequena", [1]),
			serie("grande", [100]),
			serie("media", [50]),
			serie("outra", [40]),
			serie("mini", [2]),
			serie("micro", [1]),
		]);

		expect(p.slice(0, 4).map((s) => s.chave)).toEqual(["grande", "media", "outra", "mini"]);
	});

	it("cinco séries cabem inteiras, sem balde", () => {
		const p = pintar(["a", "b", "c", "d", "e"].map((c) => serie(c, [1])));
		expect(p).toHaveLength(5);
		expect(p.some((s) => s.chave === "__outros__")).toBe(false);
	});
});
