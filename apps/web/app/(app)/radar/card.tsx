"use client";

import { AGUARDANDO_APROVACAO, emReais, ROTULO_DA_ESPECIE } from "@pelevia/core/browser";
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
	/** Visitas por mês nos últimos doze. Vazio quando a oportunidade é da clínica. */
	historico: number[];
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
				<div>
					<h3 className="m-0 text-body-sm font-medium text-ink">{card.cliente}</h3>
					{/*
					  A espécie estava chegando ao componente e não era desenhada.
					  "esfriando" e "aniversário" pedem conversas diferentes, e ler o
					  parágrafo inteiro para descobrir qual é custa os dez segundos que
					  o card tem.
					*/}
					<p className="m-0 mt-xxs text-micro text-muted">
						{ROTULO_DA_ESPECIE[card.especie as keyof typeof ROTULO_DA_ESPECIE] ?? card.especie}
					</p>
				</div>
				<span className="text-display-sm font-medium tabular-nums text-ink">
					{emReais(card.valorEsperadoCents)}
				</span>
			</div>

			{/*
			  A barra existe para **comparar**, não para precisar: 12% e 40% se
			  distinguem antes de a pessoa ler o número. O número fica do lado
			  porque a régua do produto é que todo número mostra a conta — e porque
			  estimativa é rotulada como estimativa, sempre.
			*/}
			<div className="mt-sm mb-base flex items-center gap-sm">
				<span
					className="h-[4px] w-[84px] shrink-0 overflow-hidden rounded-full bg-hairline-soft"
					aria-hidden="true"
				>
					<span
						className="block h-full rounded-full bg-primary"
						style={{ width: `${Math.max(2, Math.round(card.probabilidade * 100))}%` }}
					/>
				</span>
				<span className="text-micro tabular-nums text-muted">
					{Math.round(card.probabilidade * 100)}% de chance estimada
				</span>
			</div>

			{card.historico.length > 0 ? <Historico meses={card.historico} /> : null}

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
			{/*
			  Só quando o motivo diz alguma coisa.

			  A tarja é o que separa um motor de uma caixa-preta — mas
			  "Aguardando aprovação" aparecia em todos os cards, sempre igual, e
			  linha que nunca varia não é transparência, é ruído. O que vale
			  mostrar é o motivo diferente: o guarda-corpo mandando dinheiro para
			  uma pessoa decidir, por exemplo.
			*/}
			{card.motivoDaRota !== AGUARDANDO_APROVACAO ? (
				<p className="m-0 mb-md rounded-md bg-surface-soft px-base py-md text-caption-sm leading-[1.45] text-ink-body">
					<b className="font-semibold text-ink">Ficou no Radar:</b> {card.motivoDaRota}
				</p>
			) : null}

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

/**
 * Doze meses de visitas, uma barra por mês.
 *
 * O que ela responde é a pergunta que "há 146 dias" faz a pessoa calcular:
 * *ela vinha sempre?* Uma cliente que vinha todo mês e parou e outra que aparece
 * de vez em quando têm o mesmo "146 dias" e não têm a mesma conversa.
 *
 * A escala é a **própria cliente** — a barra cheia é o mês em que ela mais veio.
 * Uma escala comum a todas faria a cliente de uma visita por mês virar um traço
 * plano ao lado da de pacote intensivo, que é justamente onde o sinal está.
 */
function Historico({ meses }: { meses: number[] }) {
	const teto = Math.max(...meses, 1);
	const total = meses.reduce((a, b) => a + b, 0);
	if (total === 0) return null;

	return (
		<div className="mb-md">
			<div className="mb-xs flex items-baseline justify-between text-micro text-muted">
				<span>Visitas por mês</span>
				<span>últimos 12 meses</span>
			</div>
			{/*
			 * Os meses embaixo não são enfeite: sem eles, doze barras finas com
			 * cinco vazias no fim são um borrão. É o rótulo que transforma "parou"
			 * em "parou em março".
			 */}
			<div
				className="flex h-[34px] items-end gap-[3px]"
				role="img"
				aria-label={`Visitas por mês nos últimos doze meses: ${meses.join(", ")}.`}
			>
				{meses.map((n, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: a posição é o mês; é a identidade
						key={i}
						/*
						 * Sem raio: `--r-xs` é 4px e a barra tem ~5px de largura — um
						 * canto arredondado aí vira uma cúpula. Reto é `--r-none`, que
						 * está na grade; `1px` não está, e classe fora do vocabulário
						 * não falha, só não pinta.
						 */
						className={n === 0 ? "h-[2px] flex-1 bg-hairline-soft" : "flex-1 bg-primary"}
						style={n === 0 ? undefined : { height: `${Math.max(12, (n / teto) * 100)}%` }}
					/>
				))}
			</div>
			<div className="mt-xxs flex gap-[3px]" aria-hidden="true">
				{meses.map((_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a posição é o mês; é a identidade
					<span key={i} className="flex-1 text-center text-[9px] leading-none text-muted-soft">
						{rotuloDoMes(i, meses.length)}
					</span>
				))}
			</div>
		</div>
	);
}

/**
 * O nome do mês daquela barra.
 *
 * A última posição é o mês corrente, então a contagem anda para trás a partir
 * de hoje. Fica no cliente de propósito: o rótulo é do relógio de quem olha, e
 * uma clínica que abre a tela às 23h59 do dia 31 não deve ver o mês de ontem.
 */
function rotuloDoMes(posicao: number, total: number): string {
	const d = new Date();
	d.setDate(1);
	d.setMonth(d.getMonth() - (total - 1 - posicao));
	return d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
}

const PRIMARIO =
	"rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60";
const SECUNDARIO =
	"rounded-md border border-hairline bg-surface-card px-lg py-md text-body-sm text-ink disabled:opacity-60";
const TERCIARIO = "px-md py-md text-caption-sm text-muted underline";
