import { describe, expect, it } from "vitest";
import type { AtendimentoImportado, VendaImportada } from "./belle";
import { acharNaoCasados, montarRelatorio, relatorioEmTexto } from "./relatorio";

/**
 * O relatório de conferência.
 *
 * Sem ele a importação parece perfeita, e o erro aparece meses depois: um
 * serviço íntimo citado numa mensagem, ou uma cliente com metade do histórico.
 */

function atendimento(p: Partial<AtendimentoImportado> & { cliente: string }): AtendimentoImportado {
	return {
		id: null,
		clienteCodigo: null,
		dia: "2026-07-01",
		hora: "09:00",
		chave: p.cliente.toUpperCase(),
		servico: "Limpeza",
		profissional: "Ana",
		status: "Atendido",
		telefone: null,
		...p,
	};
}

function venda(p: Partial<VendaImportada> & { cliente: string }): VendaImportada {
	return {
		id: null,
		dia: "2026-07-01",
		clienteCodigo: "1",
		chave: p.cliente.toUpperCase(),
		cpf: null,
		responsavel: null,
		servicos: ["Limpeza"],
		situacao: "Serviço - Atendido",
		contaComoReceita: true,
		brutoCents: 10_000,
		descontoCents: 0,
		liquidoCents: 10_000,
		...p,
	};
}

const ehSensivel = (t: string) => /botox|íntim/i.test(t);

describe("quem aparece de um lado só", () => {
	/**
	 * Não é erro: quem só comprou produto não tem atendimento, e quem está
	 * queimando pacote antigo não tem venda no período exportado.
	 */
	it("acha os dois sentidos", () => {
		const n = acharNaoCasados(
			[atendimento({ cliente: "SÓ ATENDEU" }), atendimento({ cliente: "AMBOS" })],
			[venda({ cliente: "SÓ COMPROU" }), venda({ cliente: "AMBOS" })],
		);

		expect(n.map((x) => x.nome).sort()).toEqual(["SÓ ATENDEU", "SÓ COMPROU"]);
		expect(n.find((x) => x.nome === "SÓ ATENDEU")?.ondeApareceu).toBe("só nos atendimentos");
		expect(n.find((x) => x.nome === "SÓ COMPROU")?.ondeApareceu).toBe("só nas vendas");
	});

	it("conta quantas linhas cada uma tem, e ordena pela maior", () => {
		const n = acharNaoCasados(
			[
				atendimento({ cliente: "MUITAS" }),
				atendimento({ cliente: "MUITAS" }),
				atendimento({ cliente: "MUITAS" }),
				atendimento({ cliente: "POUCAS" }),
			],
			[],
		);

		expect(n[0]).toMatchObject({ nome: "MUITAS", linhas: 3 });
		expect(n[1]).toMatchObject({ nome: "POUCAS", linhas: 1 });
	});

	it("todo mundo casado dá lista vazia", () => {
		expect(acharNaoCasados([atendimento({ cliente: "A" })], [venda({ cliente: "A" })])).toEqual([]);
	});
});

describe("o relatório", () => {
	const atendimentos = [
		atendimento({ cliente: "MARINA", servico: "Botox" }),
		atendimento({ cliente: "MARINA", servico: "Limpeza" }),
		atendimento({ cliente: "BIA", servico: "Limpeza", profissional: "Bia" }),
	];
	const vendas = [
		venda({ cliente: "MARINA", servicos: ["Botox"], liquidoCents: 90_000 }),
		venda({
			cliente: "MARINA",
			servicos: ["Limpeza"],
			situacao: "Serviço - Cancelado",
			contaComoReceita: false,
			liquidoCents: 50_000,
		}),
	];

	it("conta o que importou", () => {
		const r = montarRelatorio(atendimentos, vendas, 7, ehSensivel);

		expect(r.clientes).toBe(2);
		expect(r.servicos).toBe(2);
		expect(r.profissionais).toBe(2);
		expect(r.atendimentos).toBe(3);
		expect(r.vendas).toBe(2);
		expect(r.linhasIgnoradas).toBe(7);
	});

	/** Venda cancelada fora da receita — a mesma régua do resto do sistema. */
	it("a receita ignora a venda que não conta", () => {
		const r = montarRelatorio(atendimentos, vendas, 0, ehSensivel);
		expect(r.receitaCents).toBe(90_000);
		expect(r.vendasForaDaReceita).toBe(1);
	});

	/**
	 * O critério: **toda** classificação automática aparece, não só as
	 * sensíveis. A clínica precisa ver o que ficou de fora — é onde mora o
	 * erro caro.
	 */
	it("lista toda classificação, sensível e pública", () => {
		const r = montarRelatorio(atendimentos, vendas, 0, ehSensivel);

		expect(r.classificacoes.map((c) => c.nome).sort()).toEqual(["Botox", "Limpeza"]);
		expect(r.classificacoes.find((c) => c.nome === "Botox")?.privacidade).toBe("sensitive");
		expect(r.classificacoes.find((c) => c.nome === "Limpeza")?.privacidade).toBe("public");
	});

	it("o texto traz as duas listas e a conta", () => {
		const t = relatorioEmTexto(montarRelatorio(atendimentos, vendas, 3, ehSensivel));

		expect(t).toContain("[sensível] Botox");
		expect(t).toContain("[público]  Limpeza");
		expect(t).toContain("900,00");
		expect(t).toMatch(/NÃO CASADOS/);
		expect(t).toMatch(/3 linhas da planilha ignoradas/);
	});

	it("importação vazia não quebra o relatório", () => {
		const r = montarRelatorio([], [], 0, ehSensivel);
		expect(r.clientes).toBe(0);
		expect(() => relatorioEmTexto(r)).not.toThrow();
	});

	/** Lista longa é cortada com aviso, nunca em silêncio. */
	it("corta a lista longa dizendo quantos ficaram", () => {
		const muitos = Array.from({ length: 60 }, (_, i) =>
			atendimento({ cliente: `PESSOA ${i}`, chave: `PESSOA ${i}` }),
		);
		const t = relatorioEmTexto(montarRelatorio(muitos, [], 0, ehSensivel));
		expect(t).toMatch(/e mais 10\./);
	});
});
