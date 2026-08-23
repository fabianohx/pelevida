import { describe, expect, it } from "vitest";
import { conteudoIntacto, formaCanonica, hashDoConteudo } from "./hash";

describe("a forma canônica", () => {
	it("ordem de chave não muda o hash", () => {
		/**
		 * `jsonb` do Postgres não guarda ordem de chave. Se o hash dependesse
		 * dela, toda linha lida acusaria adulteração — todo dia, em toda linha.
		 */
		const a = { produto: "Botox", lote: "L-42", quantidade: 20 };
		const b = { quantidade: 20, lote: "L-42", produto: "Botox" };
		expect(hashDoConteudo(a).equals(hashDoConteudo(b))).toBe(true);
	});

	it("ordena em qualquer profundidade", () => {
		const a = { x: { b: 1, a: 2 }, y: [{ d: 3, c: 4 }] };
		const b = { y: [{ c: 4, d: 3 }], x: { a: 2, b: 1 } };
		expect(formaCanonica(a)).toBe(formaCanonica(b));
	});

	it("ordem de item em lista muda o hash", () => {
		// Lista é sequência: "têmpora, glabela" não é "glabela, têmpora".
		const a = { pontos: ["têmpora", "glabela"] };
		const b = { pontos: ["glabela", "têmpora"] };
		expect(hashDoConteudo(a).equals(hashDoConteudo(b))).toBe(false);
	});

	it("valor diferente muda o hash", () => {
		const a = { quantidade: 20 };
		const b = { quantidade: 21 };
		expect(hashDoConteudo(a).equals(hashDoConteudo(b))).toBe(false);
	});

	it("campo a mais muda o hash", () => {
		expect(hashDoConteudo({ a: 1 }).equals(hashDoConteudo({ a: 1, b: null }))).toBe(false);
	});

	it("acento sobrevive à ida e volta", () => {
		const corpo = { observacao: "edema discreto na região frontal" };
		expect(conteudoIntacto(corpo, hashDoConteudo(corpo))).toBe(true);
	});
});

describe("conferir o conteúdo", () => {
	it("corpo intacto confere", () => {
		const corpo = { produto: "Botox", lote: "L-42" };
		expect(conteudoIntacto(corpo, hashDoConteudo(corpo))).toBe(true);
	});

	it("corpo alterado não confere", () => {
		const guardado = hashDoConteudo({ lote: "L-42" });
		expect(conteudoIntacto({ lote: "L-99" }, guardado)).toBe(false);
	});

	it("hash truncado responde falso em vez de explodir", () => {
		/**
		 * `timingSafeEqual` exige tamanhos iguais e lança se diferirem — e hash
		 * truncado no banco é justamente o caso em que se quer resposta.
		 */
		const corpo = { lote: "L-42" };
		expect(() => conteudoIntacto(corpo, hashDoConteudo(corpo).subarray(0, 10))).not.toThrow();
		expect(conteudoIntacto(corpo, hashDoConteudo(corpo).subarray(0, 10))).toBe(false);
	});

	it("o hash tem 32 bytes", () => {
		expect(hashDoConteudo({ a: 1 })).toHaveLength(32);
	});
});
