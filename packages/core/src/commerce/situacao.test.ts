import { describe, expect, it } from "vitest";
import corpo from "./__fixtures__/receita.json" with { type: "json" };
import {
	contaComoReceita,
	partesDaSituacao,
	SITUACOES_DA_VENDA,
	situacaoImportada,
	vendaVale,
} from "./situacao";

describe("a situação do Belle é uma lista, não um status", () => {
	it("quebra os pares", () => {
		expect(partesDaSituacao("Plano - Aprovado, Produto - Fechado")).toEqual([
			{ tipo: "Plano", situacao: "Aprovado" },
			{ tipo: "Produto", situacao: "Fechado" },
		]);
	});

	it("o export vem com espaço sobrando e isso não pode atrapalhar", () => {
		expect(partesDaSituacao("Plano - Aprovado ")).toEqual([
			{ tipo: "Plano", situacao: "Aprovado" },
		]);
	});

	it("texto sem o separador vira situação sem tipo, em vez de sumir", () => {
		expect(partesDaSituacao("Aprovado")).toEqual([{ tipo: "", situacao: "Aprovado" }]);
	});

	it("texto vazio não produz parte fantasma", () => {
		expect(partesDaSituacao("")).toEqual([]);
		expect(partesDaSituacao(" , ")).toEqual([]);
	});
});

describe("o que vale como receita", () => {
	it("plano aprovado vale", () => {
		expect(vendaVale("Plano - Aprovado")).toBe(true);
	});

	it("cancelado e suspenso não valem", () => {
		expect(vendaVale("Serviço - Cancelado")).toBe(false);
		expect(vendaVale("Plano - Suspenso")).toBe(false);
	});

	it("uma parte ruim derruba a venda inteira", () => {
		/**
		 * A regra do protótipo, e é grosseira: uma venda de R$ 3.000 em que um
		 * serviço foi desmarcado perde os R$ 3.000. Reproduzido, não corrigido
		 * — ratear por item é melhoria, e melhoria não entra no commit da
		 * paridade.
		 */
		expect(vendaVale("Plano - Aprovado, Plano - Suspenso")).toBe(false);
		expect(vendaVale("Serviço - Atendido, Serviço - Desmarcado")).toBe(false);
	});

	it("confirmado vale, e isso é herança discutível", () => {
		/** Serviço marcado e não prestado ainda contando como receita. */
		expect(vendaVale("Serviço - Confirmado")).toBe(true);
	});

	it("venda que ainda não fechou não é receita", () => {
		expect(vendaVale("Serviço - Marcado")).toBe(false);
		expect(vendaVale("Voucher - Em Aberto, Voucher - Usado")).toBe(false);
	});
});

describe("a tradução para o vocabulário do Pelevia", () => {
	it("cancelado vira cancelled", () => {
		expect(situacaoImportada("Serviço - Cancelado")).toBe("cancelled");
	});

	it("suspenso vira suspended", () => {
		expect(situacaoImportada("Plano - Suspenso")).toBe("suspended");
	});

	it("desmarcado e em aberto viram suspended, pelo efeito no dinheiro", () => {
		expect(situacaoImportada("Serviço - Desmarcado")).toBe("suspended");
		expect(situacaoImportada("Voucher - Em Aberto, Voucher - Usado")).toBe("suspended");
	});

	it("o que vale vira confirmed", () => {
		expect(situacaoImportada("Plano - Aprovado, Produto - Fechado")).toBe("confirmed");
	});

	it("cancelado ganha de suspenso quando os dois aparecem", () => {
		/** O fato mais forte manda: venda cancelada não é venda suspensa. */
		expect(situacaoImportada("Plano - Suspenso, Serviço - Cancelado")).toBe("cancelled");
	});

	it("toda tradução cai numa situação que o sistema conhece", () => {
		for (const texto of corpo.situacoes.map((s) => s.texto)) {
			expect(SITUACOES_DA_VENDA).toContain(situacaoImportada(texto));
		}
	});

	it("só confirmed conta como receita", () => {
		expect(contaComoReceita("confirmed")).toBe(true);
		expect(contaComoReceita("cancelled")).toBe(false);
		expect(contaComoReceita("suspended")).toBe(false);
	});
});

describe("paridade com o protótipo, sobre o export real de vendas", () => {
	/**
	 * 897 vendas reais, 14 textos de situação distintos, congelados por
	 * `tools/regressao/congela-receita.py`. O número que a clínica confere é o
	 * total líquido, e é ele que fecha aqui.
	 */
	it("o veredicto bate em toda situação que aparece no export", () => {
		const divergentes = corpo.situacoes.filter((s) => vendaVale(s.texto) !== s.vale);
		expect(divergentes.map((d) => d.texto)).toEqual([]);
	});

	it("a tradução chega no mesmo veredicto que o texto cru", () => {
		/**
		 * Dois caminhos até a mesma decisão: o `vendaVale` sobre o texto e o
		 * `contaComoReceita` sobre a situação traduzida. Se a tradução perder
		 * um caso, é aqui que aparece.
		 */
		const divergentes = corpo.situacoes.filter(
			(s) => contaComoReceita(situacaoImportada(s.texto)) !== s.vale,
		);
		expect(divergentes.map((d) => d.texto)).toEqual([]);
	});

	it("a receita somada bate ao centavo com o Python", () => {
		const somada = corpo.situacoes
			.filter((s) => vendaVale(s.texto))
			.reduce((total, s) => total + s.liquidoCents, 0);

		expect(somada).toBe(corpo.receitaCents);
		/** E é menos que o bruto: se fossem iguais, o filtro não estaria filtrando. */
		expect(somada).toBeLessThan(corpo.totalCents);
	});

	it("o corpo tem venda excluída de verdade dentro", () => {
		const excluidas = corpo.situacoes.filter((s) => !s.vale);
		expect(excluidas.length).toBeGreaterThan(0);
		expect(corpo.vendas - corpo.vendasQueValem).toBe(excluidas.reduce((n, s) => n + s.vendas, 0));
	});
});
