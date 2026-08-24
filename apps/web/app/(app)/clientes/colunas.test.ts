import type { DefinicaoDeCampo } from "@pelevia/core/browser";
import { describe, expect, it } from "vitest";
import { COLUNAS, colunasDaGrade, limparPreferencia, PREFERENCIA_PADRAO } from "./colunas";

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

/**
 * As colunas dos campos personalizados.
 *
 * O catálogo deixou de ser constante: ele depende do que a clínica cadastrou.
 * A preferência gravada continua sendo dado de meses atrás, e agora tem um
 * jeito novo de envelhecer — a clínica arquivar o campo.
 */
function campo(id: string, over: Partial<DefinicaoDeCampo> = {}): DefinicaoDeCampo {
	return {
		id,
		rotulo: id,
		tipo: "texto",
		opcoes: [],
		obrigatorio: false,
		clinico: false,
		visivelParaAgente: false,
		posicao: 0,
		arquivadoEm: null,
		...over,
	};
}

describe("catálogo com campos personalizados", () => {
	it("cada campo ativo vira uma coluna não fixa", () => {
		const c = colunasDaGrade([campo("tipo_de_pele", { rotulo: "Tipo de pele" })]);
		expect(c.at(-1)).toEqual({ id: "campo:tipo_de_pele", rotulo: "Tipo de pele", fixa: false });
	});

	it("arquivado não vira coluna", () => {
		const c = colunasDaGrade([campo("antigo", { arquivadoEm: new Date() })]);
		expect(c.map((x) => x.id)).not.toContain("campo:antigo");
	});

	/**
	 * O prefixo existe por causa deste caso. Hoje o que vem depois dele é um
	 * `id`, então a colisão exigiria um campo cujo id fosse literalmente "cpf" —
	 * o teste continua porque a garantia é do prefixo, não do formato do id.
	 */
	it("um campo cujo id colide com uma coluna fixa não a substitui", () => {
		const c = colunasDaGrade([campo("cpf", { rotulo: "CPF antigo" })]);
		const ids = c.map((x) => x.id);
		expect(ids).toContain("cpf");
		expect(ids).toContain("campo:cpf");
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("preferência sobre coluna de campo personalizado", () => {
	const pele = campo("tipo_de_pele");

	it("é preservada enquanto o campo existe", () => {
		const p = limparPreferencia(
			{
				colunas: { "campo:tipo_de_pele": false },
				filtros: [{ id: "campo:tipo_de_pele", value: ["II"] }],
				ordem: [{ id: "campo:tipo_de_pele", desc: true }],
			},
			[pele],
		);
		expect(p.colunas).toEqual({ "campo:tipo_de_pele": false });
		expect(p.filtros).toHaveLength(1);
		expect(p.ordem).toHaveLength(1);
	});

	/** Sem esta linha, arquivar um campo deixa uma coluna fantasma na tela de quem a tinha. */
	it("é descartada quando o campo é arquivado", () => {
		const p = limparPreferencia(
			{
				colunas: { "campo:tipo_de_pele": false },
				filtros: [{ id: "campo:tipo_de_pele", value: ["II"] }],
				ordem: [{ id: "campo:tipo_de_pele", desc: true }],
			},
			[campo("tipo_de_pele", { arquivadoEm: new Date() })],
		);
		expect(p).toEqual({ colunas: {}, filtros: [], ordem: [] });
	});

	/**
	 * Sem definições, toda coluna personalizada é desconhecida. É o que acontece
	 * se alguém chamar `limparPreferencia` sem passar a lista — e é exatamente o
	 * bug que apagaria a preferência de todo mundo.
	 */
	it("sem a lista de campos, a coluna personalizada é descartada", () => {
		const p = limparPreferencia({ colunas: { "campo:tipo_de_pele": false } });
		expect(p.colunas).toEqual({});
	});
});
