import { describe, expect, it } from "vitest";
import type { Lote } from "./estoque";
import { gerarPlanilha, lerPlanilha } from "./estoque-planilha";

const CABECALHO = "produto;lote;validade;quantidade;custo_unitario";

describe("ler a planilha do fornecedor", () => {
	it("lê a linha completa", () => {
		const r = lerPlanilha(`${CABECALHO}\nBotox 100U;L-4210;31/12/2027;5;800,00`);
		expect(r.erros).toEqual([]);
		expect(r.linhas[0]).toEqual({
			linha: 2,
			produto: "Botox 100U",
			lote: "L-4210",
			validade: "2027-12-31",
			quantidade: 5,
			custoUnitarioCents: 80000,
		});
	});

	it("aceita vírgula como separador quando não há ponto e vírgula", () => {
		const r = lerPlanilha("produto,lote,quantidade\nSérum,L-1,3");
		expect(r.linhas[0]?.quantidade).toBe(3);
	});

	it("nome com vírgula dentro de aspas não quebra a linha", () => {
		/** "Ácido hialurônico, 1ml" existe, e sem aspas viraria duas colunas. */
		const r = lerPlanilha('produto,lote,quantidade\n"Ácido hialurônico, 1ml",L-1,2');
		expect(r.linhas[0]?.produto).toBe("Ácido hialurônico, 1ml");
	});

	it("aceita data no formato ISO também", () => {
		const r = lerPlanilha(`${CABECALHO}\nBotox;L-1;2027-12-31;1;10`);
		expect(r.linhas[0]?.validade).toBe("2027-12-31");
	});

	it("31 de fevereiro é recusado, não convertido", () => {
		/**
		 * `Date.parse` aceita e devolve 3 de março. Uma validade digitada errada
		 * virando outra data é pior que um erro na tela.
		 */
		const r = lerPlanilha(`${CABECALHO}\nBotox;L-1;31/02/2027;1;10`);
		expect(r.linhas).toEqual([]);
		expect(r.erros[0]?.coluna).toBe("validade");
	});

	it("quantidade com vírgula decimal é aceita", () => {
		const r = lerPlanilha(`${CABECALHO}\nÁcido;L-1;;2,5;10`);
		expect(r.linhas[0]?.quantidade).toBe(2.5);
	});

	it("milhar com ponto e decimal com vírgula", () => {
		const r = lerPlanilha(`${CABECALHO}\nBotox;L-1;;1;1.234,56`);
		expect(r.linhas[0]?.custoUnitarioCents).toBe(123456);
	});

	it("validade vazia é insumo que não vence, não erro", () => {
		const r = lerPlanilha(`${CABECALHO}\nLuva;L-1;;100;`);
		expect(r.erros).toEqual([]);
		expect(r.linhas[0]?.validade).toBeNull();
		expect(r.linhas[0]?.custoUnitarioCents).toBeNull();
	});

	it("uma linha ruim não derruba as boas", () => {
		/**
		 * Recusar cem linhas por causa de uma é o comportamento que faz a pessoa
		 * desistir da importação e digitar tudo à mão.
		 */
		const r = lerPlanilha(`${CABECALHO}\nBom;L-1;;5;10\nRuim;L-2;;abacaxi;10\nOutroBom;L-3;;7;10`);
		expect(r.linhas.map((l) => l.produto)).toEqual(["Bom", "OutroBom"]);
		expect(r.erros).toHaveLength(1);
		expect(r.erros[0]?.linha).toBe(3);
	});

	it("o erro diz o que veio, para a pessoa achar na planilha", () => {
		const r = lerPlanilha(`${CABECALHO}\nRuim;L-1;;abacaxi;10`);
		expect(r.erros[0]?.mensagem).toMatch(/abacaxi/);
	});

	it("quantidade zero ou negativa é recusada", () => {
		for (const q of ["0", "-3"]) {
			expect(lerPlanilha(`${CABECALHO}\nX;L-1;;${q};10`).linhas).toEqual([]);
		}
	});

	it("coluna obrigatória faltando é um erro só, no cabeçalho", () => {
		const r = lerPlanilha("produto;validade\nBotox;31/12/2027");
		expect(r.erros.map((e) => e.coluna).sort()).toEqual(["lote", "quantidade"]);
		expect(r.linhas).toEqual([]);
	});

	it("cabeçalho com espaço e maiúscula é aceito", () => {
		const r = lerPlanilha("Produto;Lote;Custo Unitario;Quantidade\nBotox;L-1;800,00;2");
		expect(r.linhas[0]?.custoUnitarioCents).toBe(80000);
	});

	it("arquivo vazio não é erro, é nada", () => {
		expect(lerPlanilha("")).toEqual({ linhas: [], erros: [] });
	});

	it("linhas em branco no meio são ignoradas", () => {
		const r = lerPlanilha(`${CABECALHO}\n\nBotox;L-1;;1;10\n\n`);
		expect(r.linhas).toHaveLength(1);
	});
});

describe("gerar a planilha", () => {
	const lote = (over: Partial<Lote> = {}): Lote => ({
		id: "l1",
		productId: "p1",
		produto: "Botox 100U",
		codigo: "L-4210",
		venceEm: new Date("2027-12-31T00:00:00Z"),
		quantidade: 5,
		minimo: 2,
		custoUnitarioCents: 80000,
		...over,
	});

	it("sai no formato que o Excel brasileiro abre com dois cliques", () => {
		/** Um export que precisa de importação assistida não é um export livre. */
		const csv = gerarPlanilha([lote()]);
		expect(csv.split("\n")[0]).toBe("produto;lote;validade;quantidade;custo_unitario");
		expect(csv.split("\n")[1]).toBe("Botox 100U;L-4210;31/12/2027;5;800,00");
	});

	it("produto com ponto e vírgula no nome sai entre aspas", () => {
		const csv = gerarPlanilha([lote({ produto: "Ácido; 1ml" })]);
		expect(csv).toContain('"Ácido; 1ml"');
	});

	it("sem validade e sem custo saem vazios, não como zero", () => {
		const csv = gerarPlanilha([lote({ venceEm: null, custoUnitarioCents: null })]);
		expect(csv.split("\n")[1]).toBe("Botox 100U;L-4210;;5;");
	});

	it("o que sai volta a entrar", () => {
		/**
		 * A ida e volta é o teste que importa num par import/export: se o
		 * próprio arquivo do sistema não é aceito de volta, o formato está
		 * errado em um dos dois lados.
		 */
		const original = lote({ quantidade: 2.5 });
		const relido = lerPlanilha(gerarPlanilha([original]));

		expect(relido.erros).toEqual([]);
		expect(relido.linhas[0]).toMatchObject({
			produto: original.produto,
			lote: original.codigo,
			validade: "2027-12-31",
			quantidade: 2.5,
			custoUnitarioCents: 80000,
		});
	});
});
