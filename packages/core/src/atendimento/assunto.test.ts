import { describe, expect, it } from "vitest";
import { classificarAssunto } from "./assunto";

/**
 * A classificação é a primeira porta do atendimento, e a única que decide
 * **sem** o modelo. Os testes aqui são sobre o que nunca pode escapar dela.
 */

describe("classificarAssunto", () => {
	it("manda assunto sensível para uma pessoa, sem passar pelo modelo", () => {
		const a = classificarAssunto("vocês fazem tratamento pra gordura localizada?");
		expect(a.classe).toBe("sensivel");
	});

	it("nunca deixa pergunta de preço cair em seguro", () => {
		for (const frase of [
			"quanto custa a limpeza de pele?",
			"qual o valor da sessão?",
			"dá pra parcelar?",
			"tem desconto se eu fechar pacote?",
			"aceita pix?",
		]) {
			const a = classificarAssunto(frase);
			expect(a.classe, frase).toBe("travado");
			expect(a.travado, frase).toBe("dinheiro");
		}
	});

	it("trata pergunta sobre o próprio caso como clínica", () => {
		for (const frase of [
			"dói muito?",
			"posso fazer grávida?",
			"tem efeito colateral?",
			"quantas sessões eu preciso?",
			"tomo um remédio de pressão, tem problema?",
			"você me garante que vai ficar bom?",
			"vocês prometem que resolve?",
		]) {
			const a = classificarAssunto(frase);
			expect(a.classe, frase).toBe("travado");
			expect(a.travado, frase).toBe("clinico");
		}
	});

	/**
	 * "Quero meu dinheiro de volta" é reclamação **e** dinheiro. Classificar
	 * como dinheiro mandaria para a recepção um pedido de reembolso em vez de
	 * uma pessoa insatisfeita, que é o que ela é.
	 */
	it("põe reclamação acima de dinheiro quando a frase é as duas", () => {
		const a = classificarAssunto("péssimo atendimento, quero meu dinheiro de volta");
		expect(a.classe).toBe("travado");
		expect(a.travado).toBe("reclamacao");
	});

	it("deixa horário e endereço no que sai sozinho", () => {
		for (const frase of [
			"vocês abrem sábado?",
			"que horas fecha hoje?",
			"onde fica a clínica?",
			"tem estacionamento?",
			"consigo remarcar meu horário?",
		]) {
			expect(classificarAssunto(frase).classe, frase).toBe("seguro");
		}
	});

	it("não inventa classe para o que não reconhece", () => {
		expect(classificarAssunto("oi, tudo bem?").classe).toBe("desconhecido");
	});

	it("é determinística: a mesma frase, o mesmo veredicto", () => {
		const frase = "quanto custa?";
		expect(classificarAssunto(frase)).toEqual(classificarAssunto(frase));
	});
});
