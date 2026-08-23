"use client";

import type { ItemDoCatalogo, WidgetNoPainel } from "@pelevia/core/browser";
import { useState, useTransition } from "react";
import { salvarPainel } from "./actions";

/**
 * A montagem do painel: incluir, tirar, reordenar.
 *
 * Fica escondida atrás de um botão porque não é o que a pessoa vem fazer. Ela
 * vem ver os números; mexer no painel é raro, e um controle permanente no topo
 * competiria com o conteúdo todo dia por um uso que acontece uma vez por mês.
 */

const BOTAO =
	"h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink " +
	"hover:border-border-strong disabled:text-muted-soft transition-colors";

const JANELAS: Array<{ v: WidgetNoPainel["janela"]; r: string }> = [
	{ v: "7d", r: "7 dias" },
	{ v: "30d", r: "30 dias" },
	{ v: "90d", r: "90 dias" },
	{ v: "12m", r: "12 meses" },
];

export function Montar({
	escolhidos,
	catalogo,
}: {
	escolhidos: WidgetNoPainel[];
	catalogo: ItemDoCatalogo[];
}) {
	const [aberto, setAberto] = useState(false);
	const [lista, setLista] = useState(escolhidos);
	const [salvando, salvar] = useTransition();

	const aplicar = (nova: WidgetNoPainel[]) => {
		setLista(nova);
		salvar(async () => {
			await salvarPainel(nova);
		});
	};

	const incluir = (id: string) => {
		const item = catalogo.find((c) => c.id === id);
		if (!item) return;
		aplicar([
			...lista,
			{
				id,
				posicao: lista.length,
				agrupamento: item.agrupamentos[0] ?? "dia",
				janela: "30d",
			},
		]);
	};

	const mover = (i: number, passo: number) => {
		const j = i + passo;
		if (j < 0 || j >= lista.length) return;
		const nova = [...lista];
		[nova[i], nova[j]] = [nova[j] as WidgetNoPainel, nova[i] as WidgetNoPainel];
		aplicar(nova.map((w, k) => ({ ...w, posicao: k })));
	};

	const disponiveis = catalogo.filter((c) => !lista.some((w) => w.id === c.id));

	return (
		<div className="mt-lg">
			<button type="button" onClick={() => setAberto((a) => !a)} className={BOTAO}>
				{aberto ? "Fechar" : "Montar painel"}
			</button>
			{salvando ? <span className="text-caption-sm text-muted ml-md">salvando…</span> : null}

			{aberto ? (
				<div className="mt-base border border-hairline-soft rounded-md p-lg max-w-[720px]">
					<h3 className="text-title font-medium text-ink m-0">No painel</h3>
					<ul className="list-none m-0 mt-md p-0 flex flex-col gap-sm">
						{lista.map((w, i) => {
							const item = catalogo.find((c) => c.id === w.id);
							return (
								<li key={w.id} className="flex items-center gap-sm flex-wrap">
									<span className="text-body-sm text-ink flex-1 min-w-[160px]">
										{item?.titulo ?? w.id}
									</span>

									{/* Agrupamento só onde ele significa algo. */}
									{item && item.agrupamentos.length > 0 ? (
										<select
											value={w.agrupamento}
											onChange={(e) =>
												aplicar(
													lista.map((x) =>
														x.id === w.id
															? {
																	...x,
																	agrupamento: e.target.value as WidgetNoPainel["agrupamento"],
																}
															: x,
													),
												)
											}
											className="h-row-compact px-sm border border-hairline rounded-sm text-caption-sm"
										>
											{item.agrupamentos.map((a) => (
												<option key={a} value={a}>
													por {a}
												</option>
											))}
										</select>
									) : null}

									<select
										value={w.janela}
										onChange={(e) =>
											aplicar(
												lista.map((x) =>
													x.id === w.id
														? { ...x, janela: e.target.value as WidgetNoPainel["janela"] }
														: x,
												),
											)
										}
										className="h-row-compact px-sm border border-hairline rounded-sm text-caption-sm"
									>
										{JANELAS.map((j) => (
											<option key={j.v} value={j.v}>
												{j.r}
											</option>
										))}
									</select>

									<button
										type="button"
										onClick={() => mover(i, -1)}
										disabled={i === 0}
										aria-label="Subir"
										className={BOTAO}
									>
										↑
									</button>
									<button
										type="button"
										onClick={() => mover(i, 1)}
										disabled={i === lista.length - 1}
										aria-label="Descer"
										className={BOTAO}
									>
										↓
									</button>
									<button
										type="button"
										onClick={() => aplicar(lista.filter((x) => x.id !== w.id))}
										className={BOTAO}
									>
										Tirar
									</button>
								</li>
							);
						})}
						{lista.length === 0 ? (
							<li className="text-caption-sm text-muted">Nenhum gráfico no painel.</li>
						) : null}
					</ul>

					{/*
					  A lista de disponíveis é o catálogo, e nada além dele. Não há
					  campo de fórmula, nem escolha de coluna: o que cada gráfico
					  soma está em código, testado, e é o mesmo número do caixa.
					*/}
					{disponiveis.length > 0 ? (
						<>
							<h3 className="text-title font-medium text-ink m-0 mt-lg">Disponíveis</h3>
							<ul className="list-none m-0 mt-md p-0 flex flex-col gap-sm">
								{disponiveis.map((c) => (
									<li key={c.id} className="flex items-center gap-md">
										<span className="flex-1">
											<span className="block text-body-sm text-ink">{c.titulo}</span>
											<span className="block text-caption-sm text-muted">{c.nota}</span>
										</span>
										<button type="button" onClick={() => incluir(c.id)} className={BOTAO}>
											Incluir
										</button>
									</li>
								))}
							</ul>
						</>
					) : null}
				</div>
			) : null}
		</div>
	);
}
