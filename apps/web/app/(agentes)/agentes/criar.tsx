"use client";

import { useActionState, useId } from "react";
import { ENTRADA } from "./[id]/estilo";
import { criarAgente, type Resposta } from "./actions";

const VAZIO: Resposta = {};

/**
 * O formulário de criar, com duas perguntas.
 *
 * Nome e o que ele faz, e só. O resto — o que ele lê, como ele fala, o que ele
 * nunca faz — mora nas seções dele, e a criação leva para lá. Perguntar tudo
 * aqui faria a dona enfrentar um upload de conversa antes de saber se este
 * agente vai existir.
 */
export function Criar() {
	const [resposta, aoCriar, criando] = useActionState(criarAgente, VAZIO);
	const nome = useId();
	const prompt = useId();

	return (
		<form
			action={aoCriar}
			className="flex max-w-[620px] flex-col gap-md rounded-md border border-hairline
			           bg-surface-card p-lg"
		>
			<div className="flex flex-col gap-xs">
				<label htmlFor={nome} className="text-body-sm font-medium text-ink">
					Nome
				</label>
				<p className="m-0 text-caption-sm text-muted">
					Como você chama ele aqui dentro. A cliente nunca vê este nome.
				</p>
				<input id={nome} name="nome" maxLength={60} className={ENTRADA} />
			</div>

			<div className="flex flex-col gap-xs">
				<label htmlFor={prompt} className="text-body-sm font-medium text-ink">
					O que ele faz
				</label>
				<p className="m-0 text-caption-sm text-muted">
					Uma ou duas frases. Isto <strong className="font-medium text-ink">soma</strong> ao
					prompt-mestre da Base de IA e dá para reescrever depois.
				</p>
				<textarea id={prompt} name="prompt" rows={4} className={ENTRADA} />
			</div>

			<div className="flex flex-wrap items-center gap-md">
				<button
					type="submit"
					disabled={criando}
					className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary
					           transition-colors hover:bg-primary-active disabled:opacity-60"
				>
					{criando ? "Criando…" : "Criar agente"}
				</button>
				{resposta.erro && (
					<span role="alert" className="text-caption-sm text-error">
						{resposta.erro}
					</span>
				)}
			</div>

			{/*
			  Ele nasce desligado, e a tela diz isso antes do clique. Um agente que
			  aparecesse ligado na lista faria a dona procurar onde desligar antes de
			  ter escrito uma linha do que ele sabe.
			*/}
			<p className="m-0 border-t border-hairline-soft pt-md text-caption-sm text-muted">
				Ele nasce desligado e fora do WhatsApp. Ensaie primeiro; ligar é um clique depois.
			</p>
		</form>
	);
}
