import { describe, expect, it } from "vitest";
import { COLUNAS, limparPreferencia, PREFERENCIA_PADRAO } from "./colunas";

/**
 * A preferência é dado de meses atrás lido por código de hoje.
 *
 * Uma coluna que saiu do catálogo, um filtro sobre ela, uma ordenação por ela:
 * os três quebram a tela de um jeito difícil de diagnosticar, porque só
 * acontece com quem mexeu nas colunas naquela versão.
 */

describe("limparPreferencia", () => {
	it("aceita o que ainda existe", () => {
		const p = limparPreferencia({
			colunas: { cpf: false, telefone: true },
			filtros: [{ id: "contato", value: ["saiu"] }],
			ordem: [{ id: "sinal", desc: true }],
		});

		expect(p.colunas).toEqual({ cpf: false, telefone: true });
		expect(p.filtros).toHaveLength(1);
		expect(p.ordem).toEqual([{ id: "sinal", desc: true }]);
	});

	/** A coluna que sumiu do catálogo é o caso que quebra a tela em silêncio. */
	it("descarta coluna, filtro e ordem de uma coluna que não existe mais", () => {
		const p = limparPreferencia({
			colunas: { profissional_favorito: false },
			filtros: [{ id: "profissional_favorito", value: ["x"] }],
			ordem: [{ id: "profissional_favorito", desc: false }],
		});

		expect(p).toEqual({ colunas: {}, filtros: [], ordem: [] });
	});

	/**
	 * Coluna fixa nunca fica escondida. Uma grade de clientes sem a coluna do
	 * nome é uma tela que não dá para consertar de dentro dela.
	 */
	it("não deixa esconder a coluna fixa", () => {
		const p = limparPreferencia({ colunas: { nome: false }, filtros: [], ordem: [] });
		expect(p.colunas.nome).toBeUndefined();
		expect(COLUNAS.find((c) => c.id === "nome")?.fixa).toBe(true);
	});

	/** O corpo de uma Server Action é entrada do usuário como qualquer outra. */
	it.each([null, undefined, 42, "texto", [], { colunas: "não é objeto" }])(
		"não quebra com %s",
		(bruta) => {
			expect(() => limparPreferencia(bruta)).not.toThrow();
		},
	);

	it("entrada inválida vira o padrão", () => {
		expect(limparPreferencia(null)).toEqual(PREFERENCIA_PADRAO);
		expect(limparPreferencia("nada disso")).toEqual(PREFERENCIA_PADRAO);
	});

	it("descarta ordem sem direção e filtro sem id", () => {
		const p = limparPreferencia({
			colunas: {},
			filtros: [{ value: ["x"] }, { id: "contato", value: ["saiu"] }],
			ordem: [{ id: "sinal" }, { id: "visitas", desc: false }],
		});

		expect(p.filtros).toHaveLength(1);
		expect(p.ordem).toEqual([{ id: "visitas", desc: false }]);
	});
});
