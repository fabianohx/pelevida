import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/belle.json";
import { type Linha, lerAtendimentos, lerVendas } from "./belle";

/**
 * Paridade com o protótipo em Python.
 *
 * As manhas do export do Belle foram descobertas em `scripts/risco_queda.py`,
 * uma a uma, contra planilhas de verdade. Este teste é o que garante que
 * nenhuma se perdeu na tradução para TypeScript — e roda no CI, onde
 * `tmp/spreadsheets` não existe, porque as linhas são sintéticas.
 *
 * Sintéticas e não recortadas do export real: **nome de cliente de verdade não
 * entra em fixture do repositório**. As manhas foram recriadas à mão — acento,
 * espaço duplo, hífen no nome, código grudado, duas etiquetas de situação.
 *
 * Regenerar: `python3 tools/regressao/congela-belle.py`.
 */

const CABECALHO_ATENDIMENTOS: Linha = [
	"ID",
	"Data",
	"Horário",
	"Cliente",
	"Tipo de Cliente",
	"Sala",
	"Serviço",
	"Tempo",
	"Profissional",
	"Plano",
	"Área/Aplicação",
	"Tipo",
	"Status",
	"Celular",
];

const CABECALHO_VENDAS: Linha = [
	"ID Venda",
	"Lançamento",
	"Cliente",
	"CPF",
	"Origem Cliente",
	"Responsável",
	"Serviço/Produto",
	"Itens da Venda",
	"Origem",
	"Parcelas",
	"Valor Bruto",
	"Valor Desconto",
	"Valor Líquido",
];

describe("paridade com o Python", () => {
	it("os atendimentos batem linha a linha", () => {
		const { linhas } = lerAtendimentos([
			["Relatório de Atendimentos"],
			CABECALHO_ATENDIMENTOS,
			...(fixture.linhas.atendimentos as Linha[]),
		]);

		expect(linhas.map((l) => ({ dia: l.dia, chave: l.chave, status: l.status }))).toEqual(
			fixture.esperado.atendimentos,
		);
	});

	it("as vendas batem linha a linha", () => {
		const { linhas } = lerVendas([
			["Demonstrativo de Vendas"],
			CABECALHO_VENDAS,
			...(fixture.linhas.vendas as Linha[]),
		]);

		expect(
			linhas.map((l) => ({
				dia: l.dia,
				chave: l.chave,
				liquidoCents: l.liquidoCents,
				vale: l.contaComoReceita,
			})),
		).toEqual(fixture.esperado.vendas);
	});

	/**
	 * A linha de forma de pagamento tem "3.483,00" na coluna de data. Sem o
	 * filtro de data, ela vira uma cliente chamada "Visa" com uma venda.
	 */
	it("a linha de forma de pagamento não vira cliente", () => {
		const { linhas, ignoradas } = lerVendas([
			["Demonstrativo de Vendas"],
			CABECALHO_VENDAS,
			...(fixture.linhas.vendas as Linha[]),
		]);

		expect(linhas).toHaveLength(2);
		expect(ignoradas).toBe(1);
		expect(linhas.map((l) => l.cliente).join(" ")).not.toMatch(/Visa|CRÉDITO/);
	});
});

/**
 * O agregado dos exports de verdade, quando eles estão na máquina.
 *
 * São números, nunca pessoas. O teste é uma âncora: se alguém mexer no parser e
 * o Python passar a ler outra coisa, este registro é o que diz o que era antes.
 * Não roda contra a planilha — ela não vai para o repositório.
 */
describe("o que o Python lê dos exports reais", () => {
	it("está registrado, para comparação futura", () => {
		const real = (fixture as { real?: Record<string, number> }).real;
		if (!real) return;

		expect(real.clientesNosAtendimentos).toBeGreaterThan(0);
		expect(real.contamComoReceita).toBeLessThanOrEqual(real.vendas as number);
		expect(real.atendidos).toBeLessThanOrEqual(real.atendimentos as number);
	});
});
