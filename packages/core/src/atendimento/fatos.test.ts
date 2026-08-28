import { describe, expect, it } from "vitest";
import { semFatosDaClinica } from "./anonimizar";

/**
 * Estes cinco textos são os exemplos de estilo reais da base de desenvolvimento
 * — os mesmos que fizeram um agente com a Base de IA **vazia** responder
 * "abrimos sábado das 9h às 14h" e "estamos na Rua T-55, 930". Ele não inventou
 * nada: recitou o exemplo. O corpo de regressão desta função são eles.
 *
 * O que cada caso protege é a fronteira entre **forma** e **conteúdo**: o
 * exemplo tem que continuar ensinando a cordialidade e o tamanho da frase, e
 * parar de ensinar o dado que envelhece.
 */
describe("semFatosDaClinica", () => {
	it("tira a faixa de horário e mantém o resto da frase", () => {
		expect(semFatosDaClinica("Atendemos sim, sábado das 9h às 14h 😊")).toBe(
			"Atendemos sim, sábado [horário] 😊",
		);
	});

	/**
	 * Um marcador por informação. "das [horário] às [horário]" ensinaria o modelo
	 * a escrever duas vezes o que é um fato só.
	 */
	it("a faixa é um fato só", () => {
		expect(semFatosDaClinica("das 9h às 14h").match(/\[horário\]/g)).toHaveLength(1);
	});

	it("hora solta também sai", () => {
		expect(semFatosDaClinica("pode vir às 15h30")).toBe("pode vir às [horário]");
	});

	/**
	 * O endereço atravessa vírgulas. Parar na primeira deixaria o número e o
	 * bairro à mostra — justamente o que localiza a clínica.
	 */
	it("o endereço sai inteiro, e o tom fica", () => {
		expect(
			semFatosDaClinica("Estamos na Rua T-55, 930, no Setor Bueno. Tem estacionamento 🙂"),
		).toBe("Estamos na [endereço]. Tem estacionamento 🙂");
	});

	it("valor em reais sai", () => {
		expect(semFatosDaClinica("sai por R$ 250,00 à vista")).toBe("sai por [valor] à vista");
	});

	/**
	 * O contra-exemplo, e é o que impede a máscara de comer a conversa: número
	 * sem `h` é número. "Te ligo em 10 minutinhos" é tom puro, e some inteiro se
	 * a regra for gulosa demais.
	 */
	it("não confunde número com horário", () => {
		const t = "Perfeito, anotei aqui. Te ligo em 10 minutinhos 🙂";
		expect(semFatosDaClinica(t)).toBe(t);
	});

	it("deixa em paz o exemplo que não tem fato nenhum", () => {
		const t = "Consigo sim, de manhã tá tranquilo. Vou confirmar aqui na agenda e já te falo.";
		expect(semFatosDaClinica(t)).toBe(t);
	});
});
