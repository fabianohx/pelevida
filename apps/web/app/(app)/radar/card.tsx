"use client";

import { emReais } from "@pelevia/core/browser";
import { useActionState, useState } from "react";
import { aprovar, editarEAprovar, type Resposta, recusar } from "./actions";

/**
 * O card do Radar.
 *
 * Quatro elementos, sempre os quatro: **o valor**, **a evidência de por que
 * agora**, **a mensagem pronta** e **três botões**. Falta um e o card deixa de
 * ser decidível em dez segundos — que é o orçamento, medido com uma
 * recepcionista de verdade.
 *
 * Edição e recusa acontecem **em linha**. Um modal custa dois cliques e tira o
 * contexto da tela justamente quando a pessoa precisa dele para decidir.
 */

const VAZIO: Resposta = {};

export interface CardNaTela {
	id: string;
	cliente: string;
	especie: string;
	valorEsperadoCents: number;
	probabilidade: number;
	evidencia: Record<string, string>;
	corpo: string;
	motivoDaRota: string;
}

export function Card({ card }: { card: CardNaTela }) {
	const [aprovado, aoAprovar, aprovando] = useActionState(aprovar, VAZIO);
	const [editado, aoEditar, editando] = useActionState(editarEAprovar, VAZIO);
	const [recusado, aoRecusar, recusando] = useActionState(recusar, VAZIO);

	const [modo, setModo] = useState<"lendo" | "editando" | "recusando">("lendo");
	const [corpo, setCorpo] = useState(card.corpo);

	const resposta = aprovado.feito
		? aprovado
		: editado.feito
			? editado
			: recusado.feito
				? recusado
				: { erro: aprovado.erro ?? editado.erro ?? recusado.erro };

	if (resposta.feito) {
		return (
			<li className="rounded-md border border-hairline bg-surface-card px-lg py-md">
				<p className="m-0 text-body-sm text-muted">
					{card.cliente} · {resposta.feito}
				</p>
			</li>
		);
	}

	return (
		<li className="rounded-md border border-hairline bg-surface-card p-lg">
			{/* 1. O valor, e a conta dele. */}
			<div className="flex items-baseline justify-between gap-md">
				<h3 className="m-0 text-body-sm font-medium text-ink">{card.cliente}</h3>
				<span className="text-display-sm font-medium tabular-nums text-ink">
					{emReais(card.valorEsperadoCents)}
				</span>
			</div>
			<p className="mt-xs mb-md text-caption-sm text-muted">
				{/* Estimativa é rotulada como estimativa. Sempre. */}
				{Math.round(card.probabilidade * 100)}% de chance estimada
			</p>

			{/*
			  2. Por que agora.

			  A chave aparece. "há 45 dias" sozinho não é evidência de nada — é o
			  par "última visita: há 45 dias" que deixa a dona conferir a conta em
			  vez de confiar nela.
			*/}
			<ul className="m-0 mb-md flex list-none flex-col gap-xs p-0">
				{Object.entries(card.evidencia).map(([chave, valor]) => (
					<li key={chave} className="text-caption-sm text-muted">
						{chave}: <span className="tabular-nums text-ink-body">{valor}</span>
					</li>
				))}
			</ul>

			{/*
			  3. Por que este não saiu sozinho.

			  A tarja é o que separa um motor de uma caixa-preta: a clínica vê a
			  regra que segurou a mensagem, e é olhando essa frase que ela decide
			  se confia em soltar o piloto automático mais um passo.
			*/}
			<p className="m-0 mb-md rounded-md bg-surface-soft px-base py-md text-caption-sm leading-[1.45] text-ink-body">
				<b className="font-semibold text-ink">Ficou no Radar:</b> {card.motivoDaRota}
			</p>

			{/* 4. A mensagem pronta. */}
			{modo === "editando" ? (
				<textarea
					value={corpo}
					onChange={(e) => setCorpo(e.target.value)}
					rows={4}
					aria-label="Mensagem"
					className="mb-md w-full rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm text-ink"
				/>
			) : (
				<p className="mb-md rounded-sm bg-canvas px-md py-sm text-body-sm text-ink">{card.corpo}</p>
			)}

			{/* 5. Três botões. */}
			{modo === "lendo" && (
				<div className="flex flex-wrap items-center gap-sm">
					<form action={aoAprovar}>
						<input type="hidden" name="opportunityId" value={card.id} />
						<button type="submit" disabled={aprovando} className={PRIMARIO}>
							{aprovando ? "Enviando…" : "Enviar"}
						</button>
					</form>
					<button type="button" onClick={() => setModo("editando")} className={SECUNDARIO}>
						Editar
					</button>
					<button type="button" onClick={() => setModo("recusando")} className={TERCIARIO}>
						Agora não
					</button>
					{resposta.erro && (
						<span role="alert" className="text-caption-sm text-error">
							{resposta.erro}
						</span>
					)}
				</div>
			)}

			{modo === "editando" && (
				<form action={aoEditar} className="flex flex-wrap items-center gap-sm">
					<input type="hidden" name="opportunityId" value={card.id} />
					<input type="hidden" name="corpo" value={corpo} />
					<button type="submit" disabled={editando} className={PRIMARIO}>
						{editando ? "Enviando…" : "Enviar assim"}
					</button>
					<button
						type="button"
						onClick={() => {
							setCorpo(card.corpo);
							setModo("lendo");
						}}
						className={TERCIARIO}
					>
						Cancelar
					</button>
					{resposta.erro && (
						<span role="alert" className="text-caption-sm text-error">
							{resposta.erro}
						</span>
					)}
				</form>
			)}

			{modo === "recusando" && (
				<form action={aoRecusar} className="flex flex-wrap items-center gap-sm">
					<input type="hidden" name="opportunityId" value={card.id} />
					{/*
					 * O motivo é obrigatório: recusa sem motivo é um número, com motivo
					 * é uma correção. É o único jeito de o motor parar de sugerir o
					 * mesmo erro.
					 */}
					<input
						name="motivo"
						aria-label="Por que não"
						placeholder="Por quê?"
						className="min-w-[220px] flex-1 rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm"
					/>
					<button type="submit" disabled={recusando} className={SECUNDARIO}>
						Confirmar
					</button>
					<button type="button" onClick={() => setModo("lendo")} className={TERCIARIO}>
						Voltar
					</button>
					{resposta.erro && (
						<span role="alert" className="text-caption-sm text-error">
							{resposta.erro}
						</span>
					)}
				</form>
			)}
		</li>
	);
}

const PRIMARIO =
	"rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60";
const SECUNDARIO =
	"rounded-md border border-hairline bg-surface-card px-lg py-md text-body-sm text-ink disabled:opacity-60";
const TERCIARIO = "px-md py-md text-caption-sm text-muted underline";
