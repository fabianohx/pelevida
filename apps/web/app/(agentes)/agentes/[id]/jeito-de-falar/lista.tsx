"use client";

import { useActionState, useId, useState, useTransition } from "react";
import { ENTRADA } from "../estilo";
import {
	alternar,
	type GuiaProposto,
	gerarGuia,
	type Resposta,
	remover,
	salvarGuia,
} from "./actions";

/**
 * O guia e os exemplos, do jeito que a clínica pode corrigir.
 *
 * Os exemplos ensinam o modelo; o guia ensina a clínica. Os dois existem porque
 * um agente que só imita não é auditável — ninguém consegue dizer *por que* ele
 * falou daquele jeito, e portanto ninguém consegue discordar.
 */

const VAZIO: Resposta = {};

export interface ExemploNaLista {
	id: string;
	pergunta: string;
	resposta: string;
	classe: string;
	aprovado: boolean;
	fixado: boolean;
	indexado: boolean;
}

/**
 * O guia, com a curadoria antes de valer.
 *
 * O botão de destilar **propõe**; quem salva é a dona. Antes ele gravava direto,
 * o que fazia um clique sobrescrever, sem aviso, um guia corrigido à mão — e a
 * correção era justamente o que dava valor ao texto.
 *
 * A proposta entra no mesmo campo, editável, com um recado dizendo de onde ela
 * saiu e que ainda não vale. Enquanto ela não for salva, o que o agente usa é o
 * que já estava lá.
 */
export function Guia({ agentId, guia }: { agentId: string; guia: string }) {
	const [resposta, aoSalvar, salvando] = useActionState(salvarGuia, VAZIO);
	const [destilando, comecar] = useTransition();
	const [texto, setTexto] = useState(guia);
	const [proposta, setProposta] = useState<GuiaProposto | null>(null);
	const id = useId();

	function destilar() {
		comecar(async () => {
			const r = await gerarGuia(agentId);
			setProposta(r);
			if (r.proposta) setTexto(r.proposta);
		});
	}

	return (
		<form
			action={aoSalvar}
			className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg"
		>
			<input type="hidden" name="agentId" value={agentId} />
			<div className="flex flex-col gap-xs">
				<label htmlFor={id} className="text-body-sm font-medium">
					O jeito de falar, em palavras
				</label>
				<p className="m-0 text-caption-sm text-muted">
					Sai dos exemplos abaixo e vai junto em toda conversa. Se estiver errado, corrija: o que
					está escrito aqui é o que o agente tenta imitar.
				</p>
				<textarea
					id={id}
					name="guia"
					rows={8}
					value={texto}
					onChange={(e) => setTexto(e.target.value)}
					className={ENTRADA}
				/>
			</div>

			{proposta?.proposta && (
				<p role="status" className="m-0 text-caption-sm text-muted">
					Proposta a partir de {proposta.lidos} {proposta.lidos === 1 ? "exemplo" : "exemplos"}, em{" "}
					{proposta.conversas} {proposta.conversas === 1 ? "leitura" : "leituras"}.{" "}
					<strong>Ainda não vale</strong> — leia, corrija o que não for verdade e salve.
				</p>
			)}

			<div className="flex flex-wrap items-center gap-md">
				<button
					type="submit"
					disabled={salvando}
					className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60"
				>
					{salvando ? "Salvando…" : "Salvar"}
				</button>
				<button
					type="button"
					onClick={destilar}
					disabled={destilando}
					className="rounded-sm border border-hairline px-md py-sm text-caption-sm text-muted disabled:opacity-60"
				>
					{destilando ? "Lendo as conversas…" : "Gerar a partir dos exemplos"}
				</button>
				{proposta?.erro && (
					<span role="alert" className="text-caption-sm text-error">
						{proposta.erro}
					</span>
				)}
				{resposta.feito && (
					<span role="status" className="text-caption-sm text-muted">
						{resposta.feito}
					</span>
				)}
				{resposta.erro && (
					<span role="alert" className="text-caption-sm text-error">
						{resposta.erro}
					</span>
				)}
			</div>
		</form>
	);
}

export function Lista({
	agentId,
	exemplos,
}: {
	agentId: string;
	exemplos: readonly ExemploNaLista[];
}) {
	const [ocupado, comecar] = useTransition();

	if (exemplos.length === 0) {
		return (
			<p className="text-body-sm text-muted">
				Nenhum exemplo ainda. Suba uma conversa acima — sem exemplo, o agente fala como um modelo de
				linguagem fala, e não como esta clínica fala.
			</p>
		);
	}

	return (
		<ul className="m-0 flex list-none flex-col gap-sm p-0">
			{exemplos.map((e) => (
				<li
					key={e.id}
					className={`rounded-md border border-hairline p-md ${e.aprovado ? "" : "opacity-60"}`}
				>
					<p className="m-0 text-caption-sm text-muted">{e.pergunta}</p>
					<p className="m-0 mt-xs text-body-sm">{e.resposta}</p>

					<div className="mt-sm flex flex-wrap items-center gap-md text-caption-sm text-muted">
						<span>{ROTULO[e.classe] ?? e.classe}</span>

						<label className="flex items-center gap-xs">
							<input
								type="checkbox"
								checked={e.aprovado}
								disabled={ocupado}
								onChange={(ev) =>
									comecar(
										async () => void (await alternar(agentId, e.id, "aprovado", ev.target.checked)),
									)
								}
							/>
							Usar
						</label>

						{/*
						 * Fixar põe o exemplo no pedaço estável do prompt, que o
						 * fornecedor serve do cache. É uma escolha de custo disfarçada
						 * de preferência — por isso o texto diz o que ela faz.
						 */}
						<label className="flex items-center gap-xs">
							<input
								type="checkbox"
								checked={e.fixado}
								disabled={ocupado || !e.aprovado}
								onChange={(ev) =>
									comecar(
										async () => void (await alternar(agentId, e.id, "fixado", ev.target.checked)),
									)
								}
							/>
							Sempre junto
						</label>

						{!e.indexado && e.aprovado && <span>indexando…</span>}

						<button
							type="button"
							onClick={() => comecar(async () => void (await remover(agentId, e.id)))}
							disabled={ocupado}
							className="text-error"
						>
							Apagar
						</button>
					</div>
				</li>
			))}
		</ul>
	);
}

const ROTULO: Record<string, string> = {
	seguro: "horário, lugar ou informação",
	travado: "assunto de uma pessoa",
	desconhecido: "conversa",
};
