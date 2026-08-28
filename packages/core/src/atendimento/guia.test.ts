import { describe, expect, it } from "vitest";
import { lotesDeExemplos, pedidoDeConsolidacao, pedidoDeObservacoes } from "./guia";

/**
 * O destilador em dois tempos: observar cada lote, depois consolidar.
 *
 * O que estes testes protegem não é o texto do prompt — é a diferença entre os
 * dois tempos. Observação pede evidência; consolidação descarta o que aparece
 * uma vez só. Trocar um pelo outro produz um guia que soa certo e descreve uma
 * conversa em vez de uma pessoa.
 */

describe("destilar muitas conversas", () => {
	const ex = (n: number) =>
		Array.from({ length: n }, (_, i) => ({ pergunta: `p${i}`, resposta: `r${i}` }));

	it("corta em lotes de trinta", () => {
		expect(lotesDeExemplos(ex(70)).map((l) => l.length)).toEqual([30, 30, 10]);
	});

	it("lista vazia não vira lote vazio", () => {
		expect(lotesDeExemplos([])).toEqual([]);
	});

	/**
	 * Observação sem evidência é adjetivo, e adjetivo é o que a dona já sabia
	 * escrever sozinha — foi por isso que descrever o próprio tom não funcionou.
	 */
	it("o primeiro tempo exige o trecho que comprova", () => {
		const p = pedidoDeObservacoes(ex(2));
		expect(p).toContain("entre aspas");
		expect(p).toContain("p0");
	});

	/**
	 * É a única coisa que a consolidação enxerga e a observação não: ela viu um
	 * lote, esta vê todos.
	 */
	it("o segundo tempo descarta o que aparece uma vez só", () => {
		const p = pedidoDeConsolidacao(["usa emoji", "não usa emoji"]);
		expect(p).toContain("uma vez só é acaso");
		expect(p).toContain("2 conversa(s)");
	});

	it("o segundo tempo pede a linha sobre dizer não", () => {
		expect(pedidoDeConsolidacao(["x"])).toContain("não pode responder");
	});
});
