import { describe, expect, it } from "vitest";
import {
	acharCabecalho,
	chaveDoNome,
	classificarServicos,
	codigoENome,
	contaComoVenda,
	dataBR,
	dinheiroBR,
	type Linha,
	lerAtendimentos,
	lerVendas,
	servicosDaVenda,
} from "./belle";

/**
 * As manhas do export do Belle.
 *
 * Todas já tinham sido resolvidas no protótipo em Python, e nenhuma delas
 * estoura quando dá errado: uma data lida ao contrário só põe a cliente no mês
 * errado, e ninguém percebe até o relatório do trimestre.
 */

describe("data no formato brasileiro", () => {
	/** `new Date("02/09/2024")` lê 9 de fevereiro. É o erro clássico. */
	it("02/09/2024 é 2 de setembro", () => {
		expect(dataBR("02/09/2024")).toBe("2024-09-02");
	});

	it.each(["26/08/2024", "01/01/2026", "31/12/2025"])("%s vira ISO", (s) => {
		const iso = dataBR(s);
		expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		const [a, m, d] = s.split("/");
		expect(iso).toBe(`${d}-${m}-${a}`);
	});

	it.each(["", "nan", "Total Geral", "2024-08-26", "31/02/2024", "00/01/2024", "26/13/2024"])(
		"%s não é data",
		(s) => {
			expect(dataBR(s)).toBeNull();
		},
	);
});

describe("dinheiro no formato brasileiro", () => {
	/** `parseFloat("1.234,56")` para no ponto e devolve 1. */
	it.each([
		["1.234,56", 123_456],
		["3.483,00", 348_300],
		["806.521,83", 80_652_183],
		["0,00", 0],
		["90", 9_000],
		["1.000", 100_000],
		["12,5", 1_250],
	])("%s vira %s centavos", (s, cents) => {
		expect(dinheiroBR(s)).toBe(cents);
	});

	/** Em centavos por string: `1234.56 * 100` é 123455.99999999999. */
	it("não perde centavo no ponto flutuante", () => {
		expect(dinheiroBR("1.234,56")).toBe(123_456);
		expect(dinheiroBR("0,07")).toBe(7);
		expect(dinheiroBR("1.111,11")).toBe(111_111);
	});

	it("aceita negativo dos dois jeitos", () => {
		expect(dinheiroBR("-1.234,56")).toBe(-123_456);
		expect(dinheiroBR("(1.234,56)")).toBe(-123_456);
	});

	it.each(["", "-", "nan", "abc", "1,234.56"])("%s não é dinheiro", (s) => {
		expect(dinheiroBR(s)).toBeNull();
	});
});

describe("código grudado no nome", () => {
	it("corta no primeiro hífen", () => {
		expect(codigoENome("14648261-JAKELINE HADASSA DE OLIVEIRA")).toEqual({
			codigo: "14648261",
			nome: "JAKELINE HADASSA DE OLIVEIRA",
		});
	});

	/** Cortar no último hífen devolveria "Clara". */
	it("nome com hífen sobrevive inteiro", () => {
		expect(codigoENome("123-ANA-CLARA SOUZA").nome).toBe("ANA-CLARA SOUZA");
	});

	/**
	 * "CRÉDITO ITAÚ 1X - Visa/Master" aparece na coluna de cliente: é linha de
	 * forma de pagamento, não pessoa. Sem o teste de dígito ela viraria uma
	 * cliente chamada "Visa/Master".
	 */
	it("prefixo que não é número não é código", () => {
		expect(codigoENome("CRÉDITO ITAÚ 1X - Visa/Master")).toEqual({
			codigo: null,
			nome: "CRÉDITO ITAÚ 1X - Visa/Master",
		});
	});

	it("sem hífen devolve o nome inteiro", () => {
		expect(codigoENome("MARINA SOUZA")).toEqual({ codigo: null, nome: "MARINA SOUZA" });
	});
});

describe("a chave de junção", () => {
	/** As três planilhas escrevem o mesmo nome de jeitos diferentes. */
	it("ignora acento, caixa e espaço", () => {
		expect(chaveDoNome("Jakeline  Hadássa ")).toBe("JAKELINE HADASSA");
		expect(chaveDoNome("JOSÉ DA SILVA")).toBe(chaveDoNome("jose  da silva"));
	});

	it("ç vira c", () => {
		expect(chaveDoNome("Conceição")).toBe("CONCEICAO");
	});
});

describe("situação que não é venda", () => {
	it.each([
		["Plano - Aprovado", true],
		["Serviço - Atendido", true],
		["Produto - Fechado", true],
		["Plano - Aprovado, Produto - Fechado", true],
		["Serviço - Desmarcado", false],
		["Plano - Suspenso", false],
		["Serviço - Cancelado", false],
		["Serviço - Marcado", false],
		["Voucher - Em Aberto, Voucher - Usado", false],
	])("%s → %s", (s, esperado) => {
		expect(contaComoVenda(s)).toBe(esperado);
	});

	/**
	 * Uma etiqueta de não-venda derruba a linha inteira, mesmo acompanhada de
	 * uma de venda. Conservador de propósito: contar a mais infla a receita de
	 * estreia, que é o número pelo qual a clínica julga o sistema.
	 */
	it("uma etiqueta ruim derruba a linha misturada", () => {
		expect(contaComoVenda("Plano - Aprovado, Serviço - Cancelado")).toBe(false);
	});

	it("vazio não é venda", () => {
		expect(contaComoVenda("")).toBe(false);
		expect(contaComoVenda(null)).toBe(false);
	});
});

describe("serviços juntos numa célula", () => {
	it("separa por vírgula e limpa o espaço", () => {
		expect(servicosDaVenda("STRIORT ESTRIAS , DRENAGEM LINFÁTICA ")).toEqual([
			"STRIORT ESTRIAS",
			"DRENAGEM LINFÁTICA",
		]);
	});

	it("célula vazia dá lista vazia", () => {
		expect(servicosDaVenda("")).toEqual([]);
		expect(servicosDaVenda(null)).toEqual([]);
	});
});

describe("achar o cabeçalho", () => {
	const planilha: Linha[] = [
		["Relatório de Atendimentos", null, null],
		["ID", "Data", "Cliente"],
		["1", "26/08/2024", "MARINA"],
	];

	/** "Pule duas linhas" quebra em silêncio na versão seguinte do relatório. */
	it("acha pelo conteúdo, não pela posição", () => {
		expect(acharCabecalho(planilha, ["ID", "Data", "Cliente"])).toBe(1);
	});

	it("ignora acento na comparação", () => {
		expect(acharCabecalho([["Serviço", "Profissional"]], ["SERVICO", "profissional"])).toBe(0);
	});

	it("devolve -1 quando não acha", () => {
		expect(acharCabecalho(planilha, ["Coluna Inexistente"])).toBe(-1);
	});
});

describe("ler o relatório de atendimentos", () => {
	const planilha: Linha[] = [
		[
			"Relatório de Atendimentos",
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
		],
		[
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
		],
		[
			"33407714",
			"26/08/2024",
			"09:00",
			"LETICIA DE JESUS",
			null,
			null,
			"51536-PLANO CORPORAL",
			"120",
			"Ludmilla",
			"406071741",
			null,
			"Serviço",
			"Desmarcado",
			"(61)99166-9923",
		],
		[
			"Total Geral",
			"1.234,00",
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
		],
		[
			"33407715",
			"02/09/2024",
			"10:00",
			"JOSÉ DA SILVA",
			null,
			null,
			"9-LIMPEZA",
			"60",
			"Ana",
			null,
			null,
			"Serviço",
			"Atendido",
			null,
		],
	];

	/**
	 * A coluna se chama `phone_e164` e o nome é um contrato. A importação
	 * entrava com o formato do Belle — `(61)99166-9923` — e nada reclamava,
	 * porque nada lia o telefone ainda. Quem reclamaria é o WhatsApp, com
	 * `numero_invalido`, e o remetente tiraria a mensagem da fila achando que o
	 * número é ruim: mil e trezentas mensagens perdidas por um `+55`.
	 */
	it("o telefone entra em E.164, não como o Belle escreve", () => {
		expect(lerAtendimentos(planilha).linhas[0]?.telefone).toBe("+5561991669923");
	});

	/** Sem celular na linha, nulo — e não string vazia, que viraria um cadastro. */
	it("linha sem celular entra nula", () => {
		expect(lerAtendimentos(planilha).linhas[1]?.telefone).toBeNull();
	});

	it("lê as linhas de dados e conta as ignoradas", () => {
		const { linhas, ignoradas } = lerAtendimentos(planilha);
		expect(linhas).toHaveLength(2);
		expect(ignoradas).toBe(1);
	});

	it("tira o código do nome do serviço", () => {
		expect(lerAtendimentos(planilha).linhas[0]?.servico).toBe("PLANO CORPORAL");
	});

	it("a chave do nome já vem dobrada", () => {
		expect(lerAtendimentos(planilha).linhas[1]?.chave).toBe("JOSE DA SILVA");
	});

	it("linha de total não vira atendimento", () => {
		expect(lerAtendimentos(planilha).linhas.map((l) => l.cliente)).not.toContain("Total Geral");
	});
});

describe("ler o demonstrativo de vendas", () => {
	const planilha: Linha[] = [
		[
			"Demonstrativo de Vendas",
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
		],
		[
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
		],
		[
			"CRÉDITO ITAÚ 9X - Visa",
			"3.483,00",
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
		],
		[
			"1",
			"05/07/2026",
			"14648261-JAKELINE HADASSA",
			"123",
			null,
			"Ludmilla",
			"Plano",
			"STRIORT ESTRIAS , DRENAGEM ",
			"Plano - Aprovado",
			"1",
			"1.000,00",
			"100,00",
			"900,00",
		],
		[
			"2",
			"06/07/2026",
			"8216692-CAROLINE SOARES",
			null,
			null,
			null,
			"Serviço",
			"AVALIAÇÃO ",
			"Serviço - Cancelado",
			"1",
			"500,00",
			"0,00",
			"500,00",
		],
	];

	it("pula a linha de forma de pagamento", () => {
		const { linhas } = lerVendas(planilha);
		expect(linhas).toHaveLength(2);
		expect(linhas.map((l) => l.cliente)).not.toContain("CRÉDITO ITAÚ 9X - Visa");
	});

	it("separa código e nome da cliente", () => {
		const v = lerVendas(planilha).linhas[0];
		expect(v?.clienteCodigo).toBe("14648261");
		expect(v?.cliente).toBe("JAKELINE HADASSA");
	});

	it("marca a cancelada como fora da receita", () => {
		const [ok, cancelada] = lerVendas(planilha).linhas;
		expect(ok?.contaComoReceita).toBe(true);
		expect(cancelada?.contaComoReceita).toBe(false);
	});

	it("lê os três valores em centavos", () => {
		const v = lerVendas(planilha).linhas[0];
		expect(v?.brutoCents).toBe(100_000);
		expect(v?.descontoCents).toBe(10_000);
		expect(v?.liquidoCents).toBe(90_000);
	});

	it("separa os serviços da venda", () => {
		expect(lerVendas(planilha).linhas[0]?.servicos).toEqual(["STRIORT ESTRIAS", "DRENAGEM"]);
	});

	it("sem cabeçalho, falha alto em vez de importar lixo", () => {
		expect(() => lerVendas([["nada", "aqui"]])).toThrow(/cabeçalho/);
	});
});

describe("classificação de privacidade", () => {
	const ehSensivel = (t: string) => /botox|toxina|íntim/i.test(t);

	it("marca o sensível e diz por quê", () => {
		const c = classificarServicos(["Botox", "Limpeza de pele"], ehSensivel);
		expect(c[0]).toMatchObject({ nome: "Botox", privacidade: "sensitive" });
		expect(c[0]?.motivo).toBeTruthy();
		expect(c[1]).toMatchObject({ nome: "Limpeza de pele", privacidade: "public", motivo: null });
	});

	/** A lista inteira entra no relatório: a clínica precisa ver antes de confiar. */
	it("devolve todos, sem duplicata e em ordem", () => {
		const c = classificarServicos(["Peeling", "Botox", "Peeling"], ehSensivel);
		expect(c.map((x) => x.nome)).toEqual(["Botox", "Peeling"]);
	});
});
