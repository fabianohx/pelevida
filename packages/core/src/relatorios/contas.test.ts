import { describe, expect, it } from "vitest";
import {
	linhaDeServico,
	liquidoDoPeriodo,
	participacao,
	sessoesRealizadas,
	ticketDoPeriodo,
} from "./contas";

/**
 * A conta é o valor de retorno da mesma função que calcula o número.
 *
 * Não dá para ter um sem o outro, e é isso que impede a regra "todo número
 * mostra a conta" de morrer na segunda coluna que alguém acrescentar.
 */

describe("nenhum número sai sem conta", () => {
	it.each([
		["líquido", liquidoDoPeriodo({ brutoCents: 100, descontoCents: 0, liquidoCents: 100 })],
		["ticket", ticketDoPeriodo({ liquidoCents: 100, vendas: 1 })],
		["ticket vazio", ticketDoPeriodo({ liquidoCents: 0, vendas: 0 })],
		["serviço", linhaDeServico({ descricao: "Botox", liquidoCents: 100, itens: 1 })],
		["participação", participacao(50, 100)],
		["participação vazia", participacao(0, 0)],
		["sessões", sessoesRealizadas({ descricao: "Botox", realizadas: 1, vendidas: 1 })],
	])("%s tem conta não vazia", (_rotulo, n) => {
		expect(n.conta.length).toBeGreaterThan(5);
	});
});

describe("o líquido explica o desconto", () => {
	/**
	 * "Por que o total não bate com o que eu vendi" é a pergunta que sempre vem.
	 * A resposta é o desconto, e escondê-la faz a clínica desconfiar do sistema
	 * em vez de olhar a política de desconto dela.
	 */
	it("mostra bruto menos desconto", () => {
		const n = liquidoDoPeriodo({
			brutoCents: 1_300_00,
			descontoCents: 60_00,
			liquidoCents: 1_240_00,
		});
		expect(n.texto).toContain("1.240,00");
		expect(n.conta).toContain("1.300,00");
		expect(n.conta).toContain("60,00");
	});

	it("sem desconto, diz que não houve em vez de somar zero", () => {
		const n = liquidoDoPeriodo({ brutoCents: 500_00, descontoCents: 0, liquidoCents: 500_00 });
		expect(n.conta).toMatch(/sem desconto/);
		expect(n.conta).not.toContain("−");
	});
});

describe("ticket", () => {
	it("divide pelo número de vendas e mostra a divisão", () => {
		const n = ticketDoPeriodo({ liquidoCents: 900_00, vendas: 3 });
		expect(n.texto).toContain("300,00");
		expect(n.conta).toContain("÷ 3 vendas");
	});

	it("sem venda não inventa zero", () => {
		expect(ticketDoPeriodo({ liquidoCents: 0, vendas: 0 }).texto).toBe("—");
	});

	it("concorda no singular", () => {
		expect(ticketDoPeriodo({ liquidoCents: 100, vendas: 1 }).conta).toContain("÷ 1 venda");
	});
});

describe("serviço", () => {
	/**
	 * Trinta sessões a mil e cem a trezentos rendem quase o mesmo e são negócios
	 * diferentes. Só o preço médio separa os dois.
	 */
	it("mostra quantas vezes e o preço médio", () => {
		const n = linhaDeServico({ descricao: "Botox", liquidoCents: 30_000_00, itens: 30 });
		expect(n.conta).toContain("30 vezes");
		expect(n.conta).toContain("1.000,00");
	});
});

describe("participação", () => {
	/** 42% de dez mil e 42% de dois milhões viram a mesma frase numa reunião. */
	it("o percentual vem com o total ao lado", () => {
		const n = participacao(420_00, 1_000_00);
		expect(n.texto).toBe("42,0%");
		expect(n.conta).toContain("1.000,00");
	});

	it("total zero não divide por zero", () => {
		expect(participacao(0, 0).texto).toBe("—");
	});
});

describe("sessões realizadas contra vendidas", () => {
	/**
	 * Um pacote de dez vendido em janeiro é uma venda em janeiro e dez sessões
	 * espalhadas pelo semestre. O relatório mostra os dois lado a lado para a
	 * confusão não acontecer em silêncio.
	 */
	it("explica a sobra como pacote ou plano", () => {
		const n = sessoesRealizadas({ descricao: "Botox", realizadas: 12, vendidas: 3 });
		expect(n.conta).toContain("3 vendidas");
		expect(n.conta).toMatch(/9 vieram de pacote ou plano/);
	});

	it("explica a falta como ainda não realizada", () => {
		const n = sessoesRealizadas({ descricao: "Botox", realizadas: 2, vendidas: 10 });
		expect(n.conta).toMatch(/8 ainda não foram realizadas/);
	});

	it("quando bate, diz que bate", () => {
		const n = sessoesRealizadas({ descricao: "Botox", realizadas: 4, vendidas: 4 });
		expect(n.conta).toMatch(/todas realizadas/);
	});

	it("concorda no singular dos dois lados", () => {
		expect(sessoesRealizadas({ descricao: "x", realizadas: 2, vendidas: 1 }).conta).toContain(
			"1 veio de pacote ou plano",
		);
		expect(sessoesRealizadas({ descricao: "x", realizadas: 1, vendidas: 2 }).conta).toContain(
			"1 ainda não foi realizada",
		);
	});
});
