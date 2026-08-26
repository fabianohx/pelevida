import { describe, expect, it } from "vitest";
import { nomeDeExibicao } from "./nome";

/**
 * A regra tem uma linha que é o assunto todo: **mão humana vence heurística**.
 * Qualquer minúscula no nome significa que alguém o escreveu, e o que alguém
 * escreveu não se "conserta".
 */
describe("nome de exibição", () => {
	it("desfaz a caixa alta da importação", () => {
		expect(nomeDeExibicao("MAYARA ALMEIDA")).toBe("Mayara Almeida");
	});

	it("deixa as partículas do meio em minúscula", () => {
		expect(nomeDeExibicao("ELIENE DE FÁTIMA RODRIGUES DE MESQUITA")).toBe(
			"Eliene de Fátima Rodrigues de Mesquita",
		);
	});

	it("não mexe em nome que já tem minúscula", () => {
		/**
		 * `McDonald`, `van Gogh`, `d'Ávila`: grafias que a clínica digitou e que
		 * uma regra nossa estragaria. A presença de minúscula é a prova de que
		 * houve escolha.
		 */
		expect(nomeDeExibicao("Ana McDonald")).toBe("Ana McDonald");
		expect(nomeDeExibicao("Ana de Souza")).toBe("Ana de Souza");
	});

	it("uma partícula no começo continua maiúscula", () => {
		expect(nomeDeExibicao("DA SILVA JUNIOR")).toBe("Da Silva Junior");
	});

	it("o hífen também recebe maiúscula", () => {
		expect(nomeDeExibicao("MARIA-CLARA SOUZA")).toBe("Maria-Clara Souza");
	});

	it("preserva o espaçamento original", () => {
		expect(nomeDeExibicao("ANA  PAULA")).toBe("Ana  Paula");
	});

	it("aguenta nome vazio", () => {
		expect(nomeDeExibicao("")).toBe("");
	});
});
