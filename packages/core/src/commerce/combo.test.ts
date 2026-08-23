import { describe, expect, it } from "vitest";
import {
	type Combo,
	fraseDaEconomia,
	type ItemDoCombo,
	itensDaVendaDoCombo,
	somaDasPartes,
	validarCombo,
} from "./combo";
import { calcularVenda } from "./venda";

const servico = (over: Partial<ItemDoCombo> = {}): ItemDoCombo => ({
	especie: "service",
	serviceId: "radio",
	productId: null,
	descricao: "Radiofrequência",
	quantidade: 5,
	tabelaCents: 30000,
	...over,
});

const produto = (over: Partial<ItemDoCombo> = {}): ItemDoCombo => ({
	especie: "product",
	serviceId: null,
	productId: "serum",
	descricao: "Sérum",
	quantidade: 1,
	tabelaCents: 12000,
	...over,
});

const combo = (over: Partial<Omit<Combo, "id">> = {}): Omit<Combo, "id"> => ({
	nome: "Verão",
	precoCents: 120000,
	validadeDias: 180,
	situacao: "active",
	destaque: false,
	itens: [servico(), produto()],
	...over,
});

const valido = (over: Partial<Omit<Combo, "id">> = {}) => {
	const r = validarCombo(combo(over));
	if (!r.ok) throw new Error(`recusado: ${JSON.stringify(r.recusas)}`);
	return r.combo;
};

describe("um pacote precisa ser promoção", () => {
	it("abaixo da soma das partes passa", () => {
		/** Soma: 5 × 300 + 120 = R$ 1.620. Preço: R$ 1.200. */
		const r = validarCombo(combo());
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.combo.somaDasPartesCents).toBe(162000);
		expect(r.combo.economiaCents).toBe(42000);
	});

	it("exatamente a soma das partes é recusado", () => {
		/**
		 * "Economize R$ 0" numa vitrine ensina a cliente a conferir a conta da
		 * clínica.
		 */
		const r = validarCombo(combo({ precoCents: 162000 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("nao_e_promocao");
	});

	it("acima da soma das partes é recusado, e a frase mostra as duas contas", () => {
		const r = validarCombo(combo({ precoCents: 200000 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.mensagem).toMatch(/1\.620,00/);
		expect(r.recusas[0]?.mensagem).toMatch(/2\.000,00/);
	});

	it("um centavo abaixo já é promoção", () => {
		expect(validarCombo(combo({ precoCents: 161999 })).ok).toBe(true);
	});

	it("pacote vazio acusa o vazio, não a falta de promoção", () => {
		/**
		 * Soma zero acusaria "não é promoção" e esconderia o erro de verdade.
		 * A ordem das recusas importa quando uma delas é consequência da outra.
		 */
		const r = validarCombo(combo({ itens: [] }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas.map((x) => x.motivo)).toContain("sem_itens");
		expect(r.recusas.map((x) => x.motivo)).not.toContain("nao_e_promocao");
	});

	it("item sem alvo é recusado", () => {
		const r = validarCombo(combo({ itens: [servico({ serviceId: null })] }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("item_sem_alvo");
	});

	it("quantidade zero é recusada", () => {
		expect(validarCombo(combo({ itens: [servico({ quantidade: 0 }), produto()] })).ok).toBe(false);
	});

	it("preço zero é recusado", () => {
		expect(validarCombo(combo({ precoCents: 0 })).ok).toBe(false);
	});

	it("a soma das partes multiplica pela quantidade", () => {
		expect(somaDasPartes([servico({ quantidade: 3, tabelaCents: 10000 })])).toBe(30000);
	});
});

describe("a frase da economia", () => {
	it("reais primeiro, percentual depois", () => {
		/**
		 * "Economize R$ 420" se entende sem conta; "economize 26%" exige saber
		 * de quanto.
		 */
		const f = fraseDaEconomia(valido());
		const reais = f.indexOf("R$");
		const pct = f.indexOf("%");
		expect(reais).toBeGreaterThan(-1);
		expect(reais).toBeLessThan(pct);
	});

	it("mostra a base do percentual", () => {
		expect(fraseDaEconomia(valido())).toMatch(/sobre R\$\s?1\.620,00/);
	});

	it("não promete resultado", () => {
		expect(fraseDaEconomia(valido())).not.toMatch(/garant|resultado|transform/i);
	});
});

describe("o combo virando venda", () => {
	it("serviço vira pacote de sessões, produto continua produto", () => {
		const itens = itensDaVendaDoCombo(valido());
		expect(itens[0]?.especie).toBe("package");
		expect(itens[0]?.sessoes).toBe(5);
		expect(itens[1]?.especie).toBe("product");
		expect(itens[1]?.sessoes).toBeNull();
	});

	it("cada linha entra com o preço de tabela", () => {
		/**
		 * O recibo diz "Sérum 2 × R$ 120,00, desconto R$ X" em vez de um preço
		 * inventado. Quando a cliente pergunta de onde saiu o número, há
		 * resposta.
		 */
		const itens = itensDaVendaDoCombo(valido());
		const bruto = itens.reduce((s, i) => s + i.unitarioCents * i.quantidade, 0);
		expect(bruto).toBe(162000);
	});

	it("o líquido é exatamente o preço do combo", () => {
		const itens = itensDaVendaDoCombo(valido());
		const liquido = itens.reduce((s, i) => s + i.unitarioCents * i.quantidade - i.descontoCents, 0);
		expect(liquido).toBe(120000);
	});

	it("o arredondamento fecha, mesmo com preço que não divide", () => {
		const c = valido({
			precoCents: 100001,
			itens: [
				servico(),
				produto(),
				produto({ productId: "creme", descricao: "Creme", tabelaCents: 7777 }),
			],
		});
		const itens = itensDaVendaDoCombo(c);
		const liquido = itens.reduce((s, i) => s + i.unitarioCents * i.quantidade - i.descontoCents, 0);
		expect(liquido).toBe(100001);
	});

	it("a distribuição do desconto segue a proporção da tabela", () => {
		/** O serviço é 92,6% da soma; deve levar aproximadamente isso do preço. */
		const itens = itensDaVendaDoCombo(valido());
		const liquidoDoServico =
			(itens[0]?.unitarioCents ?? 0) * (itens[0]?.quantidade ?? 0) - (itens[0]?.descontoCents ?? 0);
		const proporcao = liquidoDoServico / 120000;
		expect(proporcao).toBeGreaterThan(0.9);
		expect(proporcao).toBeLessThan(0.95);
	});

	it("o resultado é uma venda válida", () => {
		/** Se `calcularVenda` recusasse, o combo não teria como ser vendido. */
		const r = calcularVenda({ itens: itensDaVendaDoCombo(valido()), descontoGeralCents: 0 });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.venda.liquidoCents).toBe(120000);
	});

	it("nenhuma linha vira estorno escondido, nem no preço mínimo", () => {
		/**
		 * Sem o teto no arredondamento, as primeiras linhas passariam do preço
		 * do combo e a última ficaria negativa.
		 */
		const c = valido({
			precoCents: 1,
			itens: [servico(), produto(), produto({ productId: "creme", descricao: "Creme" })],
		});
		const itens = itensDaVendaDoCombo(c);
		for (const i of itens) {
			expect(i.descontoCents).toBeGreaterThanOrEqual(0);
			expect(i.unitarioCents * i.quantidade - i.descontoCents).toBeGreaterThanOrEqual(0);
		}
		const liquido = itens.reduce((s, i) => s + i.unitarioCents * i.quantidade - i.descontoCents, 0);
		expect(liquido).toBe(1);
	});
});
