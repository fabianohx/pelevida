import { describe, expect, it } from "vitest";
import {
	fraseDasTaxas,
	type Lancamento,
	liquidoCents,
	type PedidoDeLancamento,
	resumirContas,
	situacaoDaConta,
	taxaDoCartao,
	validarLancamento,
} from "./lancamento";

const HOJE = new Date("2026-09-01T14:00:00Z");

const pedido = (over: Partial<PedidoDeLancamento> = {}): PedidoDeLancamento => ({
	direcao: "receivable",
	contraparte: "Cliente",
	saleId: null,
	valorCents: 30000,
	taxaCents: 0,
	venceEm: HOJE,
	metodo: "pix",
	categoria: null,
	...over,
});

const lanc = (over: Partial<Lancamento> = {}): Lancamento => ({
	id: "l1",
	direcao: "payable",
	contraparte: "Fornecedor",
	saleId: null,
	valorCents: 50000,
	taxaCents: 0,
	venceEm: HOJE,
	quitadoEm: null,
	metodo: "boleto",
	categoria: null,
	...over,
});

describe("validar o lançamento", () => {
	it("o normal passa", () => {
		expect(validarLancamento(pedido()).ok).toBe(true);
	});

	it("valor zero é recusado", () => {
		expect(validarLancamento(pedido({ valorCents: 0 })).ok).toBe(false);
	});

	it("taxa em Pix é recusada", () => {
		/**
		 * Aceitar faria a soma de taxas do mês incluir um número que não é taxa,
		 * e a clínica concluir que o cartão custa menos do que custa.
		 */
		const r = validarLancamento(pedido({ metodo: "pix", taxaCents: 500 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("taxa_sem_cartao");
	});

	it("taxa em cartão passa", () => {
		expect(validarLancamento(pedido({ metodo: "card", taxaCents: 1140 })).ok).toBe(true);
	});

	it("taxa maior que o valor é erro de digitação, sempre", () => {
		const r = validarLancamento(pedido({ metodo: "card", valorCents: 100, taxaCents: 500 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas.map((x) => x.motivo)).toContain("taxa_maior_que_valor");
	});

	it("lançamento sem venda e sem nome é recusado", () => {
		/** Uma linha que ninguém consegue explicar depois. */
		const r = validarLancamento(pedido({ contraparte: "  ", saleId: null }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("sem_contraparte");
	});

	it("lançamento com venda dispensa o nome", () => {
		expect(validarLancamento(pedido({ contraparte: null, saleId: "v1" })).ok).toBe(true);
	});
});

describe("a taxa do cartão", () => {
	it("o líquido é o valor menos a taxa", () => {
		expect(liquidoCents({ valorCents: 30000, taxaCents: 1140 })).toBe(28860);
	});

	it("arredonda para cima", () => {
		/**
		 * A adquirente arredonda a favor dela. Uma conciliação que erra um
		 * centavo por venda erra o mês inteiro.
		 */
		expect(taxaDoCartao(3333, 3.8)).toBe(Math.ceil((3333 * 3.8) / 100));
		expect(taxaDoCartao(3333, 3.8)).toBe(127);
	});

	it("percentual zero não gera taxa", () => {
		expect(taxaDoCartao(30000, 0)).toBe(0);
	});

	it("a frase diz o peso, não só o número", () => {
		/** "R$ 4.120" é abstrato; "3,8% do que passou no cartão" é uma conversa. */
		/**
		 * `toLocaleString` separa "R$" do número com espaço **não separável**
		 * (U+00A0), não com espaço comum. Comparar string exata aqui quebra por
		 * um caractere invisível — daí a expressão regular.
		 */
		expect(fraseDasTaxas(1000000, 38000)).toMatch(
			/^R\$\s380,00 em taxas — 3,8% do que passou no cartão\.$/,
		);
	});

	it("sem taxa, não inventa percentual", () => {
		expect(fraseDasTaxas(1000000, 0)).toBe("Sem taxa de cartão no período.");
	});
});

describe("a situação da conta", () => {
	it("quitada é quitada, mesmo vencida", () => {
		const l = lanc({ venceEm: new Date("2026-01-01"), quitadoEm: new Date("2026-02-01") });
		expect(situacaoDaConta(l, HOJE)).toBe("quitada");
	});

	it("vence hoje não é vencida", () => {
		expect(situacaoDaConta(lanc({ venceEm: new Date("2026-09-01") }), HOJE)).toBe("vence_hoje");
	});

	it("ontem venceu", () => {
		expect(situacaoDaConta(lanc({ venceEm: new Date("2026-08-31") }), HOJE)).toBe("vencida");
	});

	it("amanhã ainda vai vencer", () => {
		expect(situacaoDaConta(lanc({ venceEm: new Date("2026-09-02") }), HOJE)).toBe("a_vencer");
	});
});

describe("o resumo acima da lista", () => {
	const contas: Lancamento[] = [
		lanc({ id: "a", venceEm: new Date("2026-08-20"), valorCents: 10000 }),
		lanc({ id: "b", venceEm: new Date("2026-08-25"), valorCents: 20000 }),
		lanc({ id: "c", venceEm: new Date("2026-09-01"), valorCents: 30000 }),
		lanc({ id: "d", venceEm: new Date("2026-09-05"), valorCents: 40000 }),
		lanc({ id: "e", venceEm: new Date("2026-09-30"), valorCents: 50000 }),
		lanc({ id: "f", venceEm: new Date("2026-08-01"), valorCents: 99999, quitadoEm: HOJE }),
	];

	it("vencido é contado sozinho, e é o único com dano já feito", () => {
		const r = resumirContas(contas, "payable", HOJE);
		expect(r.vencidas).toBe(2);
		expect(r.vencidasCents).toBe(30000);
	});

	it("quitada não entra em nenhum bucket", () => {
		const r = resumirContas(contas, "payable", HOJE);
		expect(r.vencidasCents + r.venceHojeCents + r.proximosSeteCents).toBe(100000);
	});

	it("vence hoje é separado do que vence esta semana", () => {
		const r = resumirContas(contas, "payable", HOJE);
		expect(r.venceHojeCents).toBe(30000);
		expect(r.proximosSeteCents).toBe(40000);
	});

	it("a direção separa pagar de receber", () => {
		const r = resumirContas(contas, "receivable", HOJE);
		expect(r.vencidas).toBe(0);
	});
});
