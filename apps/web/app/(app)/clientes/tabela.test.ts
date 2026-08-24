import type { ResumoDaCliente } from "@pelevia/core/browser";
import { constructTable } from "@tanstack/table-core";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";
import { describe, expect, it } from "vitest";
import { colunas, features } from "./tabela";

const tabelaDeTeste = { ...features, coreReactivityFeature: storeReactivityBindings() };

/**
 * A tabela sem navegador.
 *
 * `constructTable` monta o mesmo modelo que o `useTable` do componente, com as
 * mesmas `features` e as mesmas colunas — só sem React em volta. É o que
 * permite verificar a contagem viva dos filtros e a ordenação da coluna Sinal
 * sem subir um navegador para clicar em botão.
 */

function cliente(p: Partial<ResumoDaCliente> & { id: string }): ResumoDaCliente {
	return {
		nome: `Cliente ${p.id}`,
		telefone: null,
		cpf: null,
		contato: "autorizado",
		visitas: 0,
		ultimaVisita: null,
		gastoCents: 0,
		ticketCents: 0,
		sinal: null,
		sinalValorCents: 0,
		sinalProbabilidade: null,
		campos: {},
		...p,
	};
}

const DADOS: ResumoDaCliente[] = [
	cliente({ id: "1", contato: "autorizado", sinal: "lapsed", sinalValorCents: 90_000 }),
	cliente({ id: "2", contato: "autorizado", sinal: "return_due", sinalValorCents: 45_000 }),
	cliente({ id: "3", contato: "autorizado", sinal: "return_due", sinalValorCents: 12_000 }),
	cliente({ id: "4", contato: "sem_consentimento", sinal: "lapsed", sinalValorCents: 200_000 }),
	cliente({ id: "5", contato: "saiu", sinal: "birthday", sinalValorCents: 0 }),
	cliente({ id: "6", contato: "autorizado" }),
];

function tabela(dados = DADOS) {
	return constructTable({
		/**
		 * As mesmas `features` da tela, mais as ligações de reatividade que o
		 * adaptador de React normalmente injeta. Sem React, elas são explícitas.
		 */
		features: tabelaDeTeste,
		columns: colunas,
		data: dados,
		getRowId: (r: ResumoDaCliente) => r.id,
	});
}

describe("a coluna Sinal", () => {
	/**
	 * A pergunta que a tela responde é "quem devo chamar primeiro", e a resposta
	 * é dinheiro. Ordenar por espécie colocaria `birthday` acima de um `lapsed`
	 * de dois mil reais só porque começa com b.
	 */
	it("ordena por valor em reais, não por nome da espécie", () => {
		const t = tabela();
		t.setSorting([{ id: "sinal", desc: true }]);

		expect(t.getRowModel().rows.map((r) => r.id)).toEqual(["4", "1", "2", "3", "5", "6"]);
	});

	/** Quem não tem sinal não some da grade: a grade é de clientes, não de sinais. */
	it("cliente sem sinal continua na lista", () => {
		const t = tabela();
		expect(t.getRowModel().rows).toHaveLength(DADOS.length);
	});
});

describe("as contagens do filtro são vivas", () => {
	/**
	 * O critério: a contagem não é um número calculado pelo servidor e congelado
	 * no primeiro desenho. Ela sai do modelo filtrado, e muda quando **outro**
	 * filtro muda.
	 */
	it("a contagem de sinal muda quando o filtro de contato muda", () => {
		const t = tabela();

		const antes = t.getColumn("sinal")?.getFacetedUniqueValues();
		expect(antes?.get("lapsed")).toBe(2);
		expect(antes?.get("return_due")).toBe(2);

		t.getColumn("contato")?.setFilterValue(["autorizado"]);

		const depois = t.getColumn("sinal")?.getFacetedUniqueValues();
		/** A cliente 4 é `sem_consentimento`: sai da conta de `lapsed`. */
		expect(depois?.get("lapsed")).toBe(1);
		expect(depois?.get("return_due")).toBe(2);
	});

	/**
	 * A faceta de uma coluna ignora o filtro **dela própria**. Sem isso, marcar
	 * uma opção zeraria a contagem de todas as outras e ninguém conseguiria
	 * marcar a segunda.
	 */
	it("o filtro de uma coluna não zera as contagens dela mesma", () => {
		const t = tabela();
		t.getColumn("contato")?.setFilterValue(["saiu"]);

		const contatos = t.getColumn("contato")?.getFacetedUniqueValues();
		expect(contatos?.get("autorizado")).toBe(4);
		expect(contatos?.get("saiu")).toBe(1);
	});
});

describe("o filtro", () => {
	it("marca mais de uma opção por vez", () => {
		const t = tabela();
		t.getColumn("contato")?.setFilterValue(["saiu", "sem_consentimento"]);

		expect(
			t
				.getRowModel()
				.rows.map((r) => r.id)
				.sort(),
		).toEqual(["4", "5"]);
	});

	it("filtro vazio traz tudo de volta", () => {
		const t = tabela();
		t.getColumn("contato")?.setFilterValue(["saiu"]);
		t.getColumn("contato")?.setFilterValue(undefined);

		expect(t.getRowModel().rows).toHaveLength(DADOS.length);
	});
});

describe("a coluna escondida", () => {
	it("some das células sem sumir dos dados", () => {
		const t = tabela();
		t.setColumnVisibility({ cpf: false });

		const primeira = t.getRowModel().rows[0];
		expect(primeira?.getVisibleCells().map((c) => c.column.id)).not.toContain("cpf");
		expect(primeira?.original.cpf).toBeNull();
	});
});
