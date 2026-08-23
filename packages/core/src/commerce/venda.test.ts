import { describe, expect, it } from "vitest";
import {
	baixasDaVenda,
	calcularVenda,
	emReais,
	fraseDoTotal,
	type ItemDaVenda,
	receitaDaVenda,
	sessoesDaVenda,
	type VendaCalculada,
} from "./venda";

const item = (over: Partial<ItemDaVenda> = {}): ItemDaVenda => ({
	especie: "service",
	serviceId: "serv-1",
	productId: null,
	descricao: "Radiofrequência",
	quantidade: 1,
	unitarioCents: 30000,
	descontoCents: 0,
	sessoes: null,
	...over,
});

const calcular = (itens: ItemDaVenda[], descontoGeralCents = 0): VendaCalculada => {
	const r = calcularVenda({ itens, descontoGeralCents });
	if (!r.ok) throw new Error(`recusada: ${JSON.stringify(r.recusas)}`);
	return r.venda;
};

describe("a conta da venda", () => {
	it("soma os itens", () => {
		const v = calcular([item(), item({ unitarioCents: 12000, descricao: "Sérum" })]);
		expect(v.brutoCents).toBe(42000);
		expect(v.liquidoCents).toBe(42000);
	});

	it("quantidade multiplica", () => {
		expect(calcular([item({ quantidade: 3 })]).brutoCents).toBe(90000);
	});

	it("desconto de item e desconto geral somam", () => {
		/**
		 * Dois níveis porque são dois pedidos diferentes: "tira dez reais desse
		 * produto" e "faz por dois mil no total". Colapsar num campo obriga
		 * alguém a fazer a conta de cabeça.
		 */
		const v = calcular([item({ descontoCents: 5000 })], 3000);
		expect(v.descontoCents).toBe(8000);
		expect(v.liquidoCents).toBe(22000);
	});

	it("desconto de cem por cento é permitido", () => {
		/** Cortesia acontece, e é uma venda de valor zero, não um erro. */
		expect(calcular([item({ descontoCents: 30000 })]).liquidoCents).toBe(0);
	});

	it("tudo em centavos inteiros", () => {
		/**
		 * Dinheiro em ponto flutuante é o erro que aparece seis meses depois,
		 * num fechamento que não bate por três centavos.
		 */
		const v = calcular([item({ unitarioCents: 3333, quantidade: 3 })]);
		expect(v.liquidoCents).toBe(9999);
		expect(Number.isInteger(v.liquidoCents)).toBe(true);
	});
});

describe("o que a venda recusa", () => {
	const recusa = (itens: ItemDaVenda[], geral = 0) => {
		const r = calcularVenda({ itens, descontoGeralCents: geral });
		if (r.ok) throw new Error("esperava recusa");
		return r.recusas;
	};

	it("venda vazia", () => {
		expect(recusa([])[0]?.motivo).toBe("sem_itens");
	});

	it("desconto maior que o item", () => {
		/** Linha negativa numa venda é estorno entrando escondido dentro de uma compra. */
		const r = recusa([item({ descontoCents: 40000 })]);
		expect(r[0]?.motivo).toBe("desconto_maior_que_item");
		expect(r[0]?.item).toBe(0);
	});

	it("desconto geral maior que o total", () => {
		expect(recusa([item()], 40000)[0]?.motivo).toBe("desconto_total_maior_que_bruto");
	});

	it("desconto de item somado ao geral estourando o total", () => {
		expect(recusa([item({ descontoCents: 20000 })], 20000)[0]?.motivo).toBe(
			"desconto_total_maior_que_bruto",
		);
	});

	it("quantidade zero, negativa ou fracionada", () => {
		for (const q of [0, -1, 1.5]) {
			expect(recusa([item({ quantidade: q })])[0]?.motivo).toBe("quantidade_invalida");
		}
	});

	it("valor negativo", () => {
		expect(recusa([item({ unitarioCents: -100 })])[0]?.motivo).toBe("valor_negativo");
	});

	it("centavo fracionado", () => {
		expect(recusa([item({ unitarioCents: 30000.5 })])[0]?.motivo).toBe("valor_negativo");
	});

	it("pacote sem dizer quantas sessões", () => {
		expect(recusa([item({ especie: "package", sessoes: null })])[0]?.motivo).toBe(
			"pacote_sem_sessoes",
		);
	});

	it("pacote sem dizer de qual serviço", () => {
		/** Crédito sem lastro: ninguém sabe do quê. */
		expect(recusa([item({ especie: "package", sessoes: 10, serviceId: null })])[0]?.motivo).toBe(
			"pacote_sem_servico",
		);
	});

	it("a recusa diz qual item, com o nome que está na tela", () => {
		const r = recusa([item(), item({ descricao: "Sérum", descontoCents: 999999 })]);
		expect(r[0]?.item).toBe(1);
		expect(r[0]?.mensagem).toMatch(/^Sérum:/);
	});

	it("vários problemas voltam juntos, não um por vez", () => {
		/** Corrigir um erro por submissão é como se abandona um formulário. */
		const r = recusa([item({ quantidade: 0 }), item({ unitarioCents: -1 })]);
		expect(r).toHaveLength(2);
	});
});

describe("o que a venda desencadeia", () => {
	it("pacote vira sessões concedidas", () => {
		const v = calcular([
			item({ especie: "package", serviceId: "radio", sessoes: 10, unitarioCents: 250000 }),
		]);
		expect(sessoesDaVenda(v)).toEqual([{ serviceId: "radio", sessoes: 10 }]);
	});

	it("dois pacotes iguais na mesma linha concedem o dobro", () => {
		const v = calcular([
			item({
				especie: "package",
				serviceId: "radio",
				sessoes: 10,
				quantidade: 2,
				unitarioCents: 250000,
			}),
		]);
		expect(sessoesDaVenda(v)).toEqual([{ serviceId: "radio", sessoes: 20 }]);
	});

	it("serviço avulso não concede sessão", () => {
		expect(sessoesDaVenda(calcular([item()]))).toEqual([]);
	});

	it("produto baixa estoque", () => {
		const v = calcular([
			item({ especie: "product", productId: "serum", serviceId: null, quantidade: 2 }),
		]);
		expect(baixasDaVenda(v)).toEqual([{ productId: "serum", quantidade: 2 }]);
	});

	it("serviço e pacote não baixam estoque na venda", () => {
		/**
		 * O insumo do serviço sai quando o atendimento é marcado como feito,
		 * que é quando ele foi de fato usado.
		 */
		const v = calcular([item(), item({ especie: "package", serviceId: "radio", sessoes: 4 })]);
		expect(baixasDaVenda(v)).toEqual([]);
	});
});

describe("receita", () => {
	const v = () => calcular([item()]);

	it("venda confirmada é receita", () => {
		expect(receitaDaVenda(v(), "confirmed")).toBe(30000);
	});

	it("cancelada e suspensa não são receita, e não são erro", () => {
		expect(receitaDaVenda(v(), "cancelled")).toBe(0);
		expect(receitaDaVenda(v(), "suspended")).toBe(0);
	});
});

describe("como aparece na tela", () => {
	it("centavos viram reais no formato brasileiro", () => {
		expect(emReais(123456).replace(/ /g, " ")).toBe("R$ 1.234,56");
	});

	it("sem desconto, só o total", () => {
		expect(fraseDoTotal(calcular([item()]))).toMatch(/^R\$/);
		expect(fraseDoTotal(calcular([item()]))).not.toMatch(/desconto/);
	});

	it("com desconto, a conta aparece", () => {
		/** Desconto que não aparece é desconto que ninguém confere no fim do dia. */
		const f = fraseDoTotal(calcular([item({ descontoCents: 5000 })]));
		expect(f).toMatch(/menos/);
		expect(f).toMatch(/desconto/);
	});
});
