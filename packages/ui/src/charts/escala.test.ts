import { describe, expect, it } from "vitest";
import { escalaDe, topoRedondo, totaisPorPosicao } from "./escala";

describe("a escala começa no zero", () => {
	/**
	 * Cortar o eixo dobra visualmente uma diferença de 3%, e a clínica decide
	 * preço em cima dessa impressão. Não há parâmetro para cortar.
	 */
	it("a fração de zero é zero, sempre", () => {
		expect(escalaDe([980, 1000, 1020]).fracao(0)).toBe(0);
		expect(escalaDe([980, 1000, 1020]).marcas[0]).toBe(0);
	});

	it("valores quase iguais ficam quase iguais na tela", () => {
		const e = escalaDe([980, 1000]);
		expect(Math.abs(e.fracao(1000) - e.fracao(980))).toBeLessThan(0.05);
	});
});

describe("o topo é redondo", () => {
	it.each([
		[3, 5],
		[7, 10],
		[12, 20],
		[23, 25],
		[250.3, 500],
		[1_800, 2_000],
	])("%s vira %s", (maior, esperado) => {
		expect(topoRedondo(maior)).toBe(esperado);
	});

	it("tudo zero não divide por zero", () => {
		const e = escalaDe([0, 0]);
		expect(e.maximo).toBe(1);
		expect(e.fracao(0)).toBe(0);
	});

	it("lista vazia não quebra", () => {
		expect(() => escalaDe([])).not.toThrow();
	});
});

describe("empilhado", () => {
	/** A escala de um empilhado é a do total; a da maior série faz a pilha estourar. */
	it("soma posição a posição", () => {
		expect(totaisPorPosicao([{ valores: [1, 2, 3] }, { valores: [10, 20, 30] }])).toEqual([
			11, 22, 33,
		]);
	});

	it("série mais curta conta como zero no que falta", () => {
		expect(totaisPorPosicao([{ valores: [1, 2, 3] }, { valores: [10] }])).toEqual([11, 2, 3]);
	});
});
