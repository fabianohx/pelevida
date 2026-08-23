import { describe, expect, it } from "vitest";
import {
	AGRUPAMENTO_PADRAO,
	CATALOGO,
	doCatalogo,
	JANELA_PADRAO,
	limparPainel,
	PAINEL_PADRAO,
} from "./catalogo";

/**
 * O catálogo é fixo em código, e o painel guardado é só uma escolha sobre ele.
 *
 * Um construtor de fórmulas transferiria para a clínica a responsabilidade de
 * saber o que é receita e o que é venda cancelada — as coisas que este sistema
 * passou meses acertando.
 */

describe("o catálogo é fixo", () => {
	it("todo item tem título, nota e feitio", () => {
		for (const c of CATALOGO) {
			expect(c.titulo.length).toBeGreaterThan(2);
			expect(c.nota.length).toBeGreaterThan(10);
			expect(["barras", "barras-horizontais"]).toContain(c.feitio);
		}
	});

	it("não há id repetido", () => {
		const ids = CATALOGO.map((c) => c.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("o painel padrão só aponta para o catálogo", () => {
		for (const w of PAINEL_PADRAO) expect(doCatalogo(w.id)).not.toBeNull();
	});

	/** O dia primeiro: quem abre de manhã quer saber sobre hoje. */
	it("o painel padrão começa no dia", () => {
		expect(PAINEL_PADRAO[0]?.agrupamento).toBe("dia");
	});
});

describe("limparPainel", () => {
	it("mantém o que existe, na ordem dada", () => {
		const p = limparPainel([
			{ id: "atendimentos", agrupamento: "mes", janela: "90d" },
			{ id: "receita", agrupamento: "dia", janela: "7d" },
		]);

		expect(p.map((w) => w.id)).toEqual(["atendimentos", "receita"]);
		expect(p.map((w) => w.posicao)).toEqual([0, 1]);
		expect(p[0]?.agrupamento).toBe("mes");
	});

	/** Gráfico que saiu do catálogo some sem levar a tela junto. */
	it("descarta id que não está no catálogo", () => {
		const p = limparPainel([{ id: "grafico-que-nao-existe" }, { id: "receita" }]);
		expect(p.map((w) => w.id)).toEqual(["receita"]);
	});

	it("descarta o duplicado em vez de desenhar duas vezes", () => {
		const p = limparPainel([{ id: "receita" }, { id: "receita" }]);
		expect(p).toHaveLength(1);
	});

	/** Agrupamento que o gráfico não suporta cai para o primeiro que ele suporta. */
	it("corrige agrupamento impossível", () => {
		const p = limparPainel([{ id: "servicos", agrupamento: "semana" }]);
		expect(p[0]?.agrupamento).toBe(AGRUPAMENTO_PADRAO);
	});

	it("período inválido vira o padrão", () => {
		const p = limparPainel([{ id: "receita", janela: "300anos" }]);
		expect(p[0]?.janela).toBe(JANELA_PADRAO);
	});

	it("posição é reatribuída: buraco e empate somem", () => {
		const p = limparPainel([
			{ id: "receita", posicao: 40 },
			{ id: "servicos", posicao: 40 },
		]);
		expect(p.map((w) => w.posicao)).toEqual([0, 1]);
	});

	it.each([null, undefined, 42, "texto", {}])("entrada %s vira o padrão", (bruto) => {
		expect(limparPainel(bruto)).toEqual(PAINEL_PADRAO);
	});

	/** Painel vazio é escolha legítima: a clínica removeu tudo. */
	it("lista vazia é painel vazio, não o padrão", () => {
		expect(limparPainel([])).toEqual([]);
	});
});
