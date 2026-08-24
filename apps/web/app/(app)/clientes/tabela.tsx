import type { DefinicaoDeCampo, ResumoDaCliente } from "@pelevia/core/browser";
import {
	emReais,
	formatCPF,
	formatPhoneBR,
	ROTULO_DA_ESPECIE,
	textoDoValor,
} from "@pelevia/core/browser";
import {
	columnFacetingFeature,
	columnFilteringFeature,
	columnSizingFeature,
	columnVisibilityFeature,
	createColumnHelper,
	createFacetedRowModel,
	createFacetedUniqueValues,
	createFilteredRowModel,
	createSortedRowModel,
	type FilterFn,
	filterFn_includesString,
	globalFilteringFeature,
	rowSortingFeature,
	type TableFeatures,
	tableFeatures,
} from "@tanstack/react-table";
import Link from "next/link";
import { idDaColuna } from "./colunas";

/**
 * A definição da tabela, separada do componente.
 *
 * Separada porque é a parte testável: `features` e `colunas` montam uma tabela
 * sem React, com `constructTable`, e é assim que a contagem viva dos filtros e
 * a ordenação da coluna Sinal são verificadas sem navegador.
 */

/**
 * "O valor da célula é um dos marcados."
 *
 * Os embutidos não servem: `arrIncludesSome` espera que a **célula** seja uma
 * lista, e aqui é o filtro que é. Sem isto, marcar uma opção filtra tudo para
 * fora e a tela parece vazia sem motivo.
 *
 * `null` vira a chave `"null"` porque é isso que a faceta mostra: "sem sinal" é
 * uma opção de filtro legítima, e a mais útil delas.
 */
const filtroUmDosMarcados: FilterFn<TableFeatures, ResumoDaCliente> = (row, id, valor) => {
	if (!Array.isArray(valor) || valor.length === 0) return true;
	const v = row.getValue(id);
	return valor.includes(v === null || v === undefined ? "null" : String(v));
};

export const features = tableFeatures({
	columnVisibilityFeature,
	columnSizingFeature,
	rowSortingFeature,
	sortedRowModel: createSortedRowModel(),
	columnFilteringFeature,
	filteredRowModel: createFilteredRowModel(),
	globalFilteringFeature,
	filterFns: {
		includesString: filterFn_includesString,
		umDosMarcados: filtroUmDosMarcados,
	},
	columnFacetingFeature,
	facetedRowModel: createFacetedRowModel(),
	facetedUniqueValues: createFacetedUniqueValues(),
});

const helper = createColumnHelper<typeof features, ResumoDaCliente>();

export const CONTATO: Record<string, string> = {
	autorizado: "autorizado",
	sem_consentimento: "sem consentimento",
	saiu: "saiu",
};

/** O rótulo por chave crua, para as facetas, que trabalham com string. */
export const ROTULO: Record<string, string> = ROTULO_DA_ESPECIE;

/**
 * Altura fixa, e é o que evita o pulo de rolagem.
 *
 * Com altura estimada, cada linha é medida ao entrar na tela e o que está
 * acima é reposicionado — a barra salta na mão de quem rola. Altura fixa
 * significa que a posição de qualquer linha é conhecida antes de ela existir.
 */
export const ALTURA_DA_LINHA = 44;

/** Quantas linhas a mais desenhar fora da janela. */
export const FOLGA = 12;

export const colunas = helper.columns([
	helper.accessor("nome", {
		id: "nome",
		header: "Nome",
		size: 260,
		cell: (c) => (
			<Link
				href={`/clientes/${c.row.original.id}`}
				className="text-ink hover:text-primary transition-colors"
			>
				{c.getValue()}
			</Link>
		),
	}),

	/**
	 * A coluna Sinal. Ordena por **valor em reais**, não por espécie: a pergunta
	 * que a tela responde é "quem devo chamar primeiro", e a resposta é dinheiro.
	 */
	helper.accessor("sinal", {
		id: "sinal",
		header: "Sinal",
		size: 220,
		filterFn: "umDosMarcados",
		sortFn: (a: { original: ResumoDaCliente }, b: { original: ResumoDaCliente }) =>
			a.original.sinalValorCents - b.original.sinalValorCents,
		cell: (c) => {
			const l = c.row.original;
			if (!l.sinal) return <span className="text-muted-soft">—</span>;
			return (
				<span className="text-ink-body">
					{ROTULO_DA_ESPECIE[l.sinal]}
					<span className="text-micro text-muted ml-xs tabular-nums">
						{emReais(l.sinalValorCents)}
						{l.sinalProbabilidade === null ? "" : ` · ${Math.round(l.sinalProbabilidade * 100)}%`}
					</span>
				</span>
			);
		},
	}),

	helper.accessor("telefone", {
		id: "telefone",
		header: "Telefone",
		size: 150,
		cell: (c) => <span className="tabular-nums">{formatPhoneBR(c.getValue())}</span>,
	}),
	helper.accessor("cpf", {
		id: "cpf",
		header: "CPF",
		size: 140,
		cell: (c) => {
			const v = c.getValue();
			return <span className="tabular-nums">{v ? formatCPF(v) : "—"}</span>;
		},
	}),
	helper.accessor("contato", {
		id: "contato",
		header: "Contato",
		size: 150,
		filterFn: "umDosMarcados",
		cell: (c) => (
			<span className={c.getValue() === "saiu" ? "text-error" : "text-ink-body"}>
				{CONTATO[c.getValue()]}
			</span>
		),
	}),
	helper.accessor("visitas", {
		id: "visitas",
		header: "Visitas",
		size: 90,
		cell: (c) => <span className="tabular-nums">{c.getValue()}</span>,
	}),
	helper.accessor("ultimaVisita", {
		id: "ultimaVisita",
		header: "Última visita",
		size: 130,
		cell: (c) => {
			const v = c.getValue();
			if (!v) return <span className="text-muted-soft">nunca</span>;
			const [ano, mes, dia] = v.split("-");
			return <span className="tabular-nums">{`${dia}/${mes}/${ano}`}</span>;
		},
	}),
	helper.accessor("gastoCents", {
		id: "gastoCents",
		header: "Gasto total",
		size: 130,
		cell: (c) => <span className="tabular-nums">{emReais(c.getValue())}</span>,
	}),
	helper.accessor("ticketCents", {
		id: "ticketCents",
		header: "Ticket",
		size: 120,
		cell: (c) => <span className="tabular-nums">{emReais(c.getValue())}</span>,
	}),
]);

/**
 * As colunas dos campos personalizados.
 *
 * Montadas a partir das definições, e não escritas à mão, porque a lista muda
 * quando a clínica mexe nos campos — e a alternativa seria uma coluna
 * cadastrada em Cadastros que nunca aparece na grade.
 *
 * `escolha` ganha faceta e as outras não. Faceta sobre um campo de texto livre
 * numa clínica de cinco mil pessoas são cinco mil botões; sobre uma lista de
 * seis opções é o filtro mais útil da tela.
 */
export function colunasDeCampos(definicoes: readonly DefinicaoDeCampo[]) {
	return definicoes
		.filter((d) => !d.arquivadoEm)
		.map((d) =>
			/**
			 * O tipo do valor é `unknown` de propósito. As colunas fixas são montadas
			 * com acessores tipados e as dinâmicas não podem ser — e `ColumnDef` é
			 * invariante no tipo do valor, então uma lista com as duas só compila se
			 * as dinâmicas nascerem no tipo mais largo.
			 */
			helper.accessor((l: ResumoDaCliente): unknown => l.campos[d.id] ?? null, {
				id: idDaColuna(d.id),
				header: d.rotulo,
				size: 150,
				...(d.tipo === "escolha" ? { filterFn: "umDosMarcados" as const } : {}),
				cell: (c: { getValue: () => unknown }) => {
					const v = c.getValue();
					if (v === null || v === undefined) return <span className="text-muted-soft">—</span>;
					return (
						<span className={d.tipo === "numero" ? "tabular-nums" : undefined}>
							{textoDoValor(d, v as string | number)}
						</span>
					);
				},
			}),
		);
}

/** As facetáveis, para a tela saber quais filtros desenhar. */
export function camposComFaceta(definicoes: readonly DefinicaoDeCampo[]) {
	return definicoes.filter((d) => !d.arquivadoEm && d.tipo === "escolha");
}
