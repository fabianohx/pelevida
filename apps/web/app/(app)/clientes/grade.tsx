"use client";

import type { DefinicaoDeCampo, ResumoDaCliente } from "@pelevia/core/browser";
import { useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { salvarPreferencia } from "./actions";
import { colunasDaGrade, idDaColuna, type PreferenciaDaGrade } from "./colunas";
import {
	ALTURA_DA_LINHA,
	CONTATO,
	camposComFaceta,
	colunas,
	colunasDeCampos,
	FOLGA,
	features,
	ROTULO,
} from "./tabela";

/**
 * A grade de clientes.
 *
 * Tudo em memória de propósito: os dados vêm inteiros do servidor e o
 * filtro, a ordenação e as contagens acontecem aqui. Filtrar no servidor daria
 * uma ida ao banco por tecla digitada — e, pior, faria as contagens do filtro
 * refletirem a página, não a clínica.
 */

const SEM_LINHAS: ResumoDaCliente[] = [];

export function Grade({
	linhas,
	preferencia,
	definicoes,
}: {
	linhas: ResumoDaCliente[];
	preferencia: PreferenciaDaGrade;
	definicoes: DefinicaoDeCampo[];
}) {
	const [colunasVisiveis, setColunasVisiveis] = useState(preferencia.colunas);
	const [filtros, setFiltros] = useState(preferencia.filtros);
	const [ordem, setOrdem] = useState(preferencia.ordem);
	const [busca, setBusca] = useState("");

	/**
	 * As colunas mudam quando a clínica mexe nos campos, então não podem ser uma
	 * constante de módulo. `useMemo` porque remontar a lista a cada tecla
	 * digitada na busca reconstruiria a tabela inteira, e são cinco mil linhas.
	 */
	const todasAsColunas = useMemo(() => [...colunas, ...colunasDeCampos(definicoes)], [definicoes]);
	const catalogo = useMemo(() => colunasDaGrade(definicoes), [definicoes]);
	const facetaveis = useMemo(() => camposComFaceta(definicoes), [definicoes]);

	const table = useTable({
		features,
		columns: todasAsColunas,
		data: linhas ?? SEM_LINHAS,
		state: { columnVisibility: colunasVisiveis, columnFilters: filtros, sorting: ordem },
		onColumnVisibilityChange: setColunasVisiveis,
		onColumnFiltersChange: setFiltros,
		onSortingChange: setOrdem,
		globalFilterFn: "includesString",
		onGlobalFilterChange: setBusca,
	});

	/**
	 * A preferência é gravada com atraso.
	 *
	 * Marcar quatro colunas seguidas são quatro escritas no banco de controle se
	 * cada clique gravar. O atraso junta as quatro numa.
	 */
	const primeira = useRef(true);
	useEffect(() => {
		if (primeira.current) {
			primeira.current = false;
			return;
		}
		const t = setTimeout(() => {
			void salvarPreferencia({ colunas: colunasVisiveis, filtros, ordem });
		}, 800);
		return () => clearTimeout(t);
	}, [colunasVisiveis, filtros, ordem]);

	const rows = table.getRowModel().rows;
	const container = useRef<HTMLDivElement>(null);
	const virtualizador = useVirtualizer({
		count: rows.length,
		getScrollElement: () => container.current,
		estimateSize: () => ALTURA_DA_LINHA,
		getItemKey: (i) => rows[i]?.id ?? i,
		overscan: FOLGA,
	});

	const facetas = useCallback(
		(id: string) => table.getColumn(id)?.getFacetedUniqueValues() ?? new Map<string, number>(),
		[table],
	);

	return (
		<>
			<div className="flex flex-wrap items-center gap-md mt-lg">
				<input
					value={busca}
					onChange={(e) => {
						setBusca(e.target.value);
						table.setGlobalFilter(e.target.value);
					}}
					placeholder="Buscar por nome, telefone, CPF"
					className="h-row-compact px-base border border-hairline rounded-sm text-body-sm w-[320px]
					           hover:border-border-strong focus:border-ink outline-none"
				/>
				<span className="text-caption-sm text-muted tabular-nums">
					{rows.length === linhas.length
						? `${linhas.length} ${linhas.length === 1 ? "pessoa" : "pessoas"}`
						: `${rows.length} de ${linhas.length}`}
				</span>
				<EscolhaDeColunas table={table} catalogo={catalogo} />
			</div>

			<div className="flex flex-wrap gap-lg mt-base">
				<Faceta
					titulo="Contato"
					opcoes={facetas("contato")}
					rotulo={(v) => CONTATO[v] ?? v}
					valor={(filtros.find((f) => f.id === "contato")?.value as string[]) ?? []}
					aoMudar={(v) => table.getColumn("contato")?.setFilterValue(v.length ? v : undefined)}
				/>
				<Faceta
					titulo="Sinal"
					opcoes={facetas("sinal")}
					rotulo={(v) => (v === "null" ? "sem sinal" : (ROTULO[v] ?? v))}
					valor={(filtros.find((f) => f.id === "sinal")?.value as string[]) ?? []}
					aoMudar={(v) => table.getColumn("sinal")?.setFilterValue(v.length ? v : undefined)}
				/>
				{facetaveis.map((d) => {
					const id = idDaColuna(d.id);
					return (
						<Faceta
							key={id}
							titulo={d.rotulo}
							opcoes={facetas(id)}
							rotulo={(v) => (v === "null" ? "em branco" : v)}
							valor={(filtros.find((f) => f.id === id)?.value as string[]) ?? []}
							aoMudar={(v) => table.getColumn(id)?.setFilterValue(v.length ? v : undefined)}
						/>
					);
				})}
			</div>

			{/*
			  A rolagem é do contêiner, não da janela: o virtualizador precisa de um
			  elemento com altura conhecida para saber o que está à vista.
			*/}
			<div
				ref={container}
				className="mt-lg border border-hairline-soft rounded-md overflow-auto h-[min(70vh,720px)]"
			>
				<table className="w-full border-collapse">
					<thead className="sticky top-0 bg-canvas z-10">
						{table.getHeaderGroups().map((g) => (
							<tr key={g.id} className="border-b border-hairline">
								{g.headers.map((h) => (
									<th
										key={h.id}
										style={{ width: h.column.getSize() }}
										className="text-left text-micro text-muted font-medium py-sm px-base"
									>
										{h.isPlaceholder ? null : (
											<button
												type="button"
												onClick={h.column.getToggleSortingHandler()}
												disabled={!h.column.getCanSort()}
												className="text-micro text-muted font-medium hover:text-ink
												           disabled:hover:text-muted transition-colors"
											>
												<table.FlexRender header={h} />
												{h.column.getIsSorted() === "asc"
													? " ↑"
													: h.column.getIsSorted() === "desc"
														? " ↓"
														: ""}
											</button>
										)}
									</th>
								))}
							</tr>
						))}
					</thead>

					<tbody style={{ height: virtualizador.getTotalSize(), position: "relative" }}>
						{virtualizador.getVirtualItems().map((item) => {
							const row = rows[item.index];
							if (!row) return null;
							return (
								<tr
									key={row.id}
									data-index={item.index}
									style={{
										position: "absolute",
										transform: `translateY(${item.start}px)`,
										width: "100%",
										display: "flex",
										height: ALTURA_DA_LINHA,
									}}
									className="border-b border-hairline-soft hover:bg-surface-soft items-center"
								>
									{row.getVisibleCells().map((cell) => (
										<td
											key={cell.id}
											style={{ width: cell.column.getSize() }}
											className="text-body-sm text-ink-body px-base truncate"
										>
											<table.FlexRender cell={cell} />
										</td>
									))}
								</tr>
							);
						})}
					</tbody>
				</table>

				{rows.length === 0 ? (
					<p className="p-lg text-body-sm text-muted">Nenhuma cliente com esses filtros.</p>
				) : null}
			</div>
		</>
	);
}

function EscolhaDeColunas({
	table,
	catalogo,
}: {
	// biome-ignore lint/suspicious/noExplicitAny: o tipo da tabela do v9 é grande demais para repetir
	table: any;
	catalogo: Array<{ id: string; rotulo: string; fixa: boolean }>;
}) {
	const [aberto, setAberto] = useState(false);

	return (
		<div className="relative ml-auto">
			<button
				type="button"
				onClick={() => setAberto((a) => !a)}
				className="h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink
				           hover:border-border-strong transition-colors"
			>
				Colunas
			</button>
			{aberto ? (
				<div
					className="absolute right-0 mt-xxs z-20 bg-canvas border border-hairline rounded-sm
					           shadow-card p-base flex flex-col gap-xs min-w-[200px]
					           max-h-[320px] overflow-y-auto"
				>
					{catalogo
						.filter((c) => !c.fixa)
						.map((c) => {
							const coluna = table.getColumn(c.id);
							return (
								<label key={c.id} className="flex items-center gap-sm cursor-pointer">
									<input
										type="checkbox"
										checked={coluna?.getIsVisible() ?? true}
										onChange={() => coluna?.toggleVisibility()}
									/>
									<span className="text-caption-sm text-ink">{c.rotulo}</span>
								</label>
							);
						})}
				</div>
			) : null}
		</div>
	);
}

/**
 * Um filtro com a contagem ao lado.
 *
 * A contagem sai de `getFacetedUniqueValues`, que recalcula sobre as **outras**
 * filtragens ativas a cada mudança. É por isso que ela é viva: não é um número
 * embutido na página pelo servidor e congelado no primeiro desenho.
 */
function Faceta({
	titulo,
	opcoes,
	rotulo,
	valor,
	aoMudar,
}: {
	titulo: string;
	opcoes: Map<unknown, number>;
	rotulo: (v: string) => string;
	valor: string[];
	aoMudar: (v: string[]) => void;
}) {
	const itens = [...opcoes.entries()]
		.map(([v, n]) => ({ chave: v === null || v === undefined ? "null" : String(v), n }))
		.sort((a, b) => b.n - a.n);

	if (itens.length === 0) return null;

	return (
		<fieldset className="border-0 p-0 m-0">
			<legend className="text-micro text-muted font-medium mb-xs">{titulo}</legend>
			<div className="flex flex-wrap gap-xs">
				{itens.map((i) => {
					const marcado = valor.includes(i.chave);
					return (
						<button
							key={i.chave}
							type="button"
							onClick={() =>
								aoMudar(marcado ? valor.filter((v) => v !== i.chave) : [...valor, i.chave])
							}
							className={`h-row-compact px-base rounded-full border text-caption-sm transition-colors ${
								marcado
									? "border-ink text-ink"
									: "border-hairline text-ink-body hover:border-border-strong"
							}`}
						>
							{rotulo(i.chave)}
							<span className="text-micro text-muted ml-xs tabular-nums">{i.n}</span>
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
