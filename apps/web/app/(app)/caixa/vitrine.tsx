"use client";

import { emReais } from "@pelevia/core/browser";
import { useActionState, useState } from "react";
import { type Resposta, venderPacotePromocional } from "./actions";

/**
 * A vitrine de pacotes promocionais no caixa.
 *
 * Só o que está ativo chega aqui — a view do banco já filtra rascunho, e é ela
 * que impede esta tela de vender um preço que ainda estava sendo pensado.
 *
 * A economia aparece **em reais primeiro**. "Economize R$ 340" se entende sem
 * fazer conta; o percentual vem junto porque ajuda a comparar dois pacotes.
 */

export interface ComboNaTela {
	id: string;
	nome: string;
	precoCents: number;
	somaDasPartesCents: number;
	economiaCents: number;
	destaque: boolean;
	itens: number;
}

const VAZIO: Resposta = {};

export function Vitrine({
	combos,
	clientes,
}: {
	combos: readonly ComboNaTela[];
	clientes: ReadonlyArray<{ id: string; nome: string }>;
}) {
	const [resposta, aoVender, vendendo] = useActionState(venderPacotePromocional, VAZIO);
	const [clientId, setClientId] = useState("");

	if (combos.length === 0) return null;

	return (
		<section className="mt-section max-w-[980px]">
			<h2 className="mb-md mt-0 text-display-sm font-medium">Pacotes</h2>

			<label className="mb-lg flex max-w-[420px] flex-col gap-xs">
				<span className="text-caption-sm text-muted">Cliente</span>
				<select
					value={clientId}
					onChange={(e) => setClientId(e.target.value)}
					className="w-full rounded-sm border border-hairline bg-surface-card px-md py-sm text-body-sm text-ink"
				>
					<option value="">Escolha</option>
					{clientes.map((c) => (
						<option key={c.id} value={c.id}>
							{c.nome}
						</option>
					))}
				</select>
			</label>

			<ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-md p-0">
				{combos.map((c) => (
					<li
						key={c.id}
						className={`rounded-md border bg-surface-card p-lg ${
							c.destaque ? "border-primary" : "border-hairline"
						}`}
					>
						<h3 className="m-0 text-body-sm font-medium text-ink">{c.nome}</h3>
						<p className="mt-xs mb-md text-caption-sm text-muted">
							{c.itens} {c.itens === 1 ? "item" : "itens"}
						</p>

						<p className="m-0 text-display-sm font-medium tabular-nums">{emReais(c.precoCents)}</p>
						<p className="mt-xs mb-lg text-caption-sm text-muted">
							{/*
							 * A soma das partes fica riscada ao lado: o desconto só
							 * significa alguma coisa contra o número de onde ele saiu.
							 */}
							<span className="line-through">{emReais(c.somaDasPartesCents)}</span> · economize{" "}
							{emReais(c.economiaCents)} (
							{Math.round((c.economiaCents / c.somaDasPartesCents) * 100)}%)
						</p>

						<form action={aoVender}>
							<input type="hidden" name="bundleId" value={c.id} />
							<input type="hidden" name="clientId" value={clientId} />
							<button
								type="submit"
								disabled={vendendo || clientId === ""}
								className="w-full rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60"
							>
								{clientId === "" ? "Escolha a cliente" : "Vender"}
							</button>
						</form>
					</li>
				))}
			</ul>

			{resposta.erro && (
				<p role="alert" className="mt-md text-body-sm text-error">
					{resposta.erro}
				</p>
			)}
			{resposta.feito && (
				<p role="status" className="mt-md text-body-sm text-muted">
					{resposta.feito}
				</p>
			)}
		</section>
	);
}
