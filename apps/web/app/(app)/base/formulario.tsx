"use client";

import { useActionState } from "react";
import { type Resposta, reindexar } from "./actions";

const VAZIO: Resposta = {};

export function Reindexar({ sourceId, desabilitado }: { sourceId: string; desabilitado: boolean }) {
	const [resposta, aoReindexar, rodando] = useActionState(reindexar, VAZIO);

	return (
		<form action={aoReindexar} className="flex items-center gap-sm">
			<input type="hidden" name="sourceId" value={sourceId} />
			<button
				type="submit"
				disabled={rodando || desabilitado}
				className="rounded-full border border-hairline px-lg py-sm text-caption-sm text-ink disabled:opacity-40"
			>
				{rodando ? "Enfileirando…" : "Ler de novo"}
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
		</form>
	);
}
