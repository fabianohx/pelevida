"use client";

import {
	MAX_CHARS_DA_REGRA,
	MAX_REGRAS_DO_AGENTE,
	type RegraDoAgente,
} from "@pelevia/core/browser";
import { useActionState, useId, useTransition } from "react";
import { ENTRADA } from "../estilo";
import { acrescentar, alternarRegra, type Resposta, removerRegra } from "./actions";

/**
 * O que fazer e o que não fazer, linha a linha.
 *
 * O mesmo painel aparece na seção de Regras e ao lado da conversa no Ensaio, e é
 * de propósito que seja **o mesmo**: mexer numa regra e mandar a mesma pergunta
 * é o ciclo inteiro desta tela. Duas cópias divergiriam, e a que divergisse
 * seria a do ensaio — a que ninguém abre para conferir.
 *
 * A moldura é de quem chama. Na seção ele é um cartão; no ensaio ele mora dentro
 * do `aside` que já tem borda. Um `nu?: boolean` aqui dentro seria este arquivo
 * carregando o layout dos dois chamadores para escolher entre duas `div`.
 *
 * **Cada linha liga e desliga sozinha**, e é isso que torna o "o que mudou"
 * legível. Editar um parágrafo de prompt responde "a resposta mudou"; desligar
 * uma linha responde *qual frase* mudou a resposta.
 *
 * Desligar não apaga: a regra desligada é o outro lado do experimento, e
 * apagá-la obrigaria a redigitá-la para voltar atrás.
 */

export interface RegraNoPainel extends RegraDoAgente {
	id: string;
	ligada: boolean;
}

const VAZIO: Resposta = {};

export function Painel({ agentId, regras }: { agentId: string; regras: readonly RegraNoPainel[] }) {
	const ligadas = regras.filter((r) => r.ligada).length;

	return (
		<div className="flex flex-col gap-md">
			<div className="flex items-baseline justify-between gap-md">
				<h2 className="m-0 text-body-sm font-medium text-ink">Regras</h2>
				<span className="text-caption-sm text-muted tabular-nums">
					{ligadas} de {regras.length} {regras.length === 1 ? "ligada" : "ligadas"}
				</span>
			</div>

			{regras.length === 0 && (
				<p className="m-0 text-caption-sm text-muted">
					Nenhuma ainda. Uma regra é uma frase — “Sempre confirme o nome antes de responder”, “Nunca
					mande áudio”.
				</p>
			)}

			{(["do", "dont"] as const).map((tipo) => {
				const doTipo = regras.filter((r) => r.tipo === tipo);
				if (doTipo.length === 0) return null;
				return (
					<section key={tipo} className="flex flex-col gap-xxs">
						<span className="text-tag font-bold uppercase tracking-[0.32px] text-muted-soft">
							{tipo === "do" ? "Sempre" : "Nunca"}
						</span>
						<ul className="m-0 flex list-none flex-col gap-xxs p-0">
							{doTipo.map((r) => (
								<Linha key={r.id} agentId={agentId} regra={r} />
							))}
						</ul>
					</section>
				);
			})}

			<Acrescentar agentId={agentId} quantas={regras.length} />

			{/*
			  Fica junto do campo, e não numa ajuda: é a primeira coisa que alguém
			  tenta escrever aqui, e a resposta muda o que a pessoa digita logo ali.
			*/}
			<p className="m-0 border-t border-hairline-soft pt-md text-caption-sm text-muted">
				Regra não concede permissão. Escrever “sempre envie sem perguntar” não libera nada: os
				limites da plataforma entram no prompt depois de tudo que a clínica escreveu.
			</p>
		</div>
	);
}

function Linha({ agentId, regra }: { agentId: string; regra: RegraNoPainel }) {
	const [mexendo, comecar] = useTransition();

	return (
		<li className="flex items-start gap-sm">
			<label className="flex min-w-0 flex-1 cursor-pointer items-start gap-sm">
				<input
					type="checkbox"
					checked={regra.ligada}
					disabled={mexendo}
					onChange={(e) =>
						comecar(async () => void (await alternarRegra(agentId, regra.id, e.target.checked)))
					}
					className="mt-[3px] accent-primary"
				/>
				<span
					className={`min-w-0 text-caption-sm ${regra.ligada ? "text-ink" : "text-muted line-through"}`}
				>
					{regra.texto}
				</span>
			</label>
			<button
				type="button"
				disabled={mexendo}
				onClick={() => comecar(async () => void (await removerRegra(agentId, regra.id)))}
				aria-label={`Apagar “${regra.texto}”`}
				className="flex-none text-caption-sm text-muted transition-colors hover:text-error
				           disabled:opacity-60"
			>
				×
			</button>
		</li>
	);
}

function Acrescentar({ agentId, quantas }: { agentId: string; quantas: number }) {
	const [resposta, aoAcrescentar, criando] = useActionState(acrescentar, VAZIO);
	const campo = useId();
	const cheio = quantas >= MAX_REGRAS_DO_AGENTE;

	return (
		<form
			action={aoAcrescentar}
			className="flex flex-col gap-sm border-t border-hairline-soft pt-md"
		>
			<input type="hidden" name="agentId" value={agentId} />

			<label htmlFor={campo} className="text-caption-sm text-muted">
				Acrescentar uma regra
			</label>
			<div className="flex flex-wrap items-center gap-sm">
				<select
					name="tipo"
					aria-label="Sempre ou nunca"
					className={`${ENTRADA} w-auto flex-none`}
					disabled={cheio}
				>
					<option value="do">Sempre</option>
					<option value="dont">Nunca</option>
				</select>
				<input
					id={campo}
					name="texto"
					maxLength={MAX_CHARS_DA_REGRA}
					disabled={cheio}
					className={`${ENTRADA} min-w-[180px] flex-1`}
				/>
				<button
					type="submit"
					disabled={criando || cheio}
					className="flex-none rounded-md border border-hairline px-md py-sm text-caption-sm
					           text-muted transition-colors hover:border-border-strong hover:bg-surface-soft
					           hover:text-ink disabled:opacity-60"
				>
					{criando ? "…" : "Acrescentar"}
				</button>
			</div>

			{cheio && (
				<span className="text-caption-sm text-muted">
					{MAX_REGRAS_DO_AGENTE} é o teto. Elas vão em toda mensagem, e o que vai em toda mensagem é
					pago em toda mensagem — apague uma para acrescentar.
				</span>
			)}
			{resposta.erro && (
				<span role="alert" className="text-caption-sm text-error">
					{resposta.erro}
				</span>
			)}
		</form>
	);
}
