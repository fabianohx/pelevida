"use client";

import { useActionState, useId } from "react";
import { criar, editar, type Resposta } from "./actions";

/**
 * O formulário do agente.
 *
 * As capacidades que a plataforma nunca concede aparecem **desabilitadas com o
 * motivo**, não escondidas. Uma clínica que não vê o trilho supõe que não
 * existe — e supor que não existe é o começo de uma discussão sobre por que o
 * agente "não obedece".
 */

const VAZIO: Resposta = {};

export interface CapacidadeNaTela {
	nome: string;
	descricao: string;
	concedivel: boolean;
	porqueNao: string | null;
}

export interface AgenteNoFormulario {
	id: string;
	nome: string;
	prompt: string;
	ligado: boolean;
	capacidades: string[];
}

export function Formulario({
	capacidades,
	agente,
}: {
	capacidades: readonly CapacidadeNaTela[];
	agente?: AgenteNoFormulario;
}) {
	const [resposta, aoSalvar, salvando] = useActionState(agente ? editar : criar, VAZIO);
	const id = useId();

	return (
		<form
			action={aoSalvar}
			className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg"
		>
			{agente && <input type="hidden" name="agentId" value={agente.id} />}

			<div className="flex flex-col gap-xs">
				<label htmlFor={`${id}-n`} className="text-caption-sm text-muted">
					Nome
				</label>
				<input id={`${id}-n`} name="nome" defaultValue={agente?.nome ?? ""} className={ENTRADA} />
			</div>

			<div className="flex flex-col gap-xs">
				<label htmlFor={`${id}-p`} className="text-caption-sm text-muted">
					Instruções deste agente
				</label>
				{/*
				 * "Soma ao prompt-mestre", nunca "substitui". A frase está aqui porque
				 * é onde a pessoa está escrevendo, e não numa página de ajuda.
				 */}
				<p className="m-0 text-caption-sm text-muted">
					Isto <strong>soma</strong> ao prompt-mestre da base. Não substitui, e não pode afrouxar os
					limites da plataforma.
				</p>
				<textarea
					id={`${id}-p`}
					name="prompt"
					rows={4}
					defaultValue={agente?.prompt ?? ""}
					className={ENTRADA}
				/>
			</div>

			<fieldset className="m-0 flex flex-col gap-xs border-0 p-0">
				<legend className="mb-xs p-0 text-caption-sm text-muted">O que ele pode fazer</legend>
				{capacidades.map((c) => (
					<label
						key={c.nome}
						className={`flex items-start gap-sm text-body-sm ${
							c.concedivel ? "text-ink" : "text-muted"
						}`}
					>
						<input
							type="checkbox"
							name="capacidade"
							value={c.nome}
							disabled={!c.concedivel}
							defaultChecked={agente?.capacidades.includes(c.nome) ?? false}
							className="mt-[3px]"
						/>
						<span>
							{c.descricao}
							{!c.concedivel && (
								<span className="block text-caption-sm text-muted">
									{/* O motivo aparece. Caixa cinza sem explicação vira chamado. */}
									Nunca concedida — {c.porqueNao}
								</span>
							)}
						</span>
					</label>
				))}
			</fieldset>

			{agente && (
				<label className="flex items-center gap-sm text-body-sm">
					<input type="checkbox" name="ligado" defaultChecked={agente.ligado} />
					Ligado
				</label>
			)}

			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={salvando}
					className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60"
				>
					{salvando ? "Salvando…" : agente ? "Salvar" : "Criar agente"}
				</button>
				{resposta.erro && (
					<span role="alert" className="text-caption-sm text-error">
						{resposta.erro}
					</span>
				)}
				{resposta.feito && (
					<span role="status" className="text-caption-sm text-muted">
						{resposta.feito}
					</span>
				)}
			</div>
		</form>
	);
}

const ENTRADA =
	"w-full rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm text-ink";
