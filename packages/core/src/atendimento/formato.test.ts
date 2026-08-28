import { describe, expect, it } from "vitest";
import { lerFormatacao, semFormatacao } from "./formato";

/** Atalho: a linha única, achatada em pares [texto, marcas]. */
const segs = (t: string) =>
	(lerFormatacao(t)[0]?.segmentos ?? []).map((s) => [s.texto, s.marcas.join("+")]);

describe("lerFormatacao", () => {
	it("texto comum sai inteiro, sem marca", () => {
		expect(segs("abrimos sábado")).toEqual([["abrimos sábado", ""]]);
	});

	/** No WhatsApp é um asterisco, não dois. */
	it("negrito é um asterisco só", () => {
		expect(segs("abrimos *sábado* de manhã")).toEqual([
			["abrimos ", ""],
			["sábado", "negrito"],
			[" de manhã", ""],
		]);
	});

	it("itálico, riscado e monoespaçado", () => {
		expect(segs("_assim_")).toEqual([["assim", "italico"]]);
		expect(segs("~assim~")).toEqual([["assim", "riscado"]]);
		expect(segs("```assim```")).toEqual([["assim", "mono"]]);
	});

	it("marcas se acumulam", () => {
		expect(segs("*_os dois_*")).toEqual([["os dois", "negrito+italico"]]);
	});

	/** Dentro de crase o conteúdo é literal — é a razão de alguém usar crase. */
	it("não procura marca dentro do monoespaçado", () => {
		expect(segs("```a *b* c```")).toEqual([["a *b* c", "mono"]]);
	});

	it("asterisco solto continua sendo asterisco", () => {
		expect(segs("2 * 3 = 6")).toEqual([["2 * 3 = 6", ""]]);
	});

	it("marcador sem fechamento não vira marca", () => {
		expect(segs("olha *isso aqui")).toEqual([["olha *isso aqui", ""]]);
	});

	/**
	 * A atendente manda três balões curtos e o modelo imita com quebras. Cada
	 * linha é estrutura, não um `\\n` dentro de um segmento.
	 */
	it("cada linha é uma linha", () => {
		const linhas = lerFormatacao("oi 🙂\n*abrimos sábado*");
		expect(linhas).toHaveLength(2);
		expect(linhas[0]?.segmentos[0]?.texto).toBe("oi 🙂");
		expect(linhas[1]?.segmentos[0]?.marcas).toEqual(["negrito"]);
	});

	it("emoji atravessa sem ser tocado", () => {
		expect(segs("pode vir 😊")).toEqual([["pode vir 😊", ""]]);
	});

	it("linha vazia não inventa segmento", () => {
		expect(lerFormatacao("a\n\nb")[1]?.segmentos).toEqual([]);
	});
});

describe("semFormatacao", () => {
	/**
	 * É o que a cliente lê, e portanto o que precisa ser conferido: um asterisco
	 * no meio de uma palavra não pode ser o que salva a frase de ser barrada.
	 */
	it("devolve o que a cliente lê", () => {
		expect(semFormatacao("*garanto* o resultado")).toBe("garanto o resultado");
	});

	it("preserva as quebras", () => {
		expect(semFormatacao("oi\n*tudo bem?*")).toBe("oi\ntudo bem?");
	});
});
