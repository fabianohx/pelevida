import { describe, expect, it } from "vitest";
import {
	adotadosDe,
	arquivosNecessarios,
	arrastadosPor,
	type ContagemDeClientes,
	chaveExterna,
	cpfRepetidoDe,
	ESCOPO_VAZIO,
	EXIGE,
	escopoVazio,
	fecharEscopo,
	OBJETOS_IMPORTAVEIS,
	totalDe,
} from "./sincronizacao";

/**
 * O escopo e o placar da importação.
 *
 * O que estes testes protegem é a diferença entre trazer a clínica e trazer
 * meia clínica sem ninguém perceber: uma dependência esquecida vira atendimento
 * órfão, e um placar mal somado faz uma planilha cortada pela metade parecer
 * completa.
 */

describe("o escopo se fecha sozinho sobre as dependências", () => {
	it("atendimentos arrasta cliente, profissional e serviço", () => {
		expect(fecharEscopo({ atendimentos: true })).toEqual({
			clientes: true,
			profissionais: true,
			servicos: true,
			atendimentos: true,
			vendas: false,
		});
	});

	it("vendas arrasta só cliente", () => {
		expect(fecharEscopo({ vendas: true })).toMatchObject({
			clientes: true,
			vendas: true,
			atendimentos: false,
			profissionais: false,
			servicos: false,
		});
	});

	it("cliente sozinho não arrasta nada", () => {
		expect(fecharEscopo({ clientes: true })).toEqual({ ...ESCOPO_VAZIO, clientes: true });
	});

	it("nada marcado é escopo vazio", () => {
		expect(escopoVazio(fecharEscopo({}))).toBe(true);
	});

	/** A tela mostra estes para a clínica não achar que marcou errado. */
	it("diz o que foi ligado por dependência", () => {
		expect(arrastadosPor({ atendimentos: true }).sort()).toEqual([
			"clientes",
			"profissionais",
			"servicos",
		]);
		expect(arrastadosPor({ clientes: true })).toEqual([]);
	});

	/**
	 * O fecho é de uma passada só. Vale enquanto nenhuma dependência tiver
	 * dependência — e este teste é o que avisa no dia em que tiver, em vez de
	 * a linha órfã avisar.
	 */
	it("nenhuma dependência tem dependência própria", () => {
		for (const o of OBJETOS_IMPORTAVEIS) {
			for (const dep of EXIGE[o]) expect(EXIGE[dep]).toEqual([]);
		}
	});
});

describe("quais planilhas o escopo pede", () => {
	/** O Belle não exporta serviço nem profissional em separado: são coluna. */
	it("serviço sozinho ainda pede o arquivo de atendimentos", () => {
		expect(arquivosNecessarios(fecharEscopo({ servicos: true }))).toEqual({
			atendimentos: true,
			vendas: false,
		});
	});

	it("cliente pede os dois, porque aparece nos dois", () => {
		expect(arquivosNecessarios(fecharEscopo({ clientes: true }))).toEqual({
			atendimentos: true,
			vendas: true,
		});
	});

	it("escopo vazio não pede arquivo nenhum", () => {
		expect(arquivosNecessarios(ESCOPO_VAZIO)).toEqual({ atendimentos: false, vendas: false });
	});
});

describe("a chave da cliente no sistema de origem", () => {
	it("usa o código do cadastro quando ele veio", () => {
		expect(chaveExterna("14648261", "jakeline hadassa")).toBe("c:14648261");
	});

	/**
	 * Sem código, o nome. É frágil e é assumido: duas homônimas viram uma. O que
	 * não pode é virar cliente nova a cada importação.
	 */
	it("cai no nome quando não veio código", () => {
		expect(chaveExterna(null, "ana souza")).toBe("n:ana souza");
		expect(chaveExterna("", "ana souza")).toBe("n:ana souza");
	});

	/** Os dois espaços de chave não se cruzam: o código 42 não é a nome "42". */
	it("código e nome não colidem", () => {
		expect(chaveExterna("42", "x")).not.toBe(chaveExterna(null, "42"));
	});
});

describe("o placar", () => {
	it("soma o que entrou, e deixa o ignorado de fora do total", () => {
		const cliente: ContagemDeClientes = {
			criados: 3,
			atualizados: 2,
			adotados: 1,
			ignorados: 9,
			cpfRepetido: 0,
		};
		expect(totalDe(cliente)).toBe(6);
	});

	/** Objeto sem a noção de adoção soma só o que ele tem, sem `in` no chamador. */
	it("objeto sem adoção soma criados e atualizados", () => {
		expect(totalDe({ criados: 4, atualizados: 1, ignorados: 2 })).toBe(5);
		expect(adotadosDe({ criados: 4, atualizados: 1, ignorados: 2 })).toBe(0);
		expect(cpfRepetidoDe({ criados: 4, atualizados: 1, ignorados: 2 })).toBe(0);
	});
});
