"use client";

import { useActionState } from "react";
import { adicionarLink, type Resposta, reindexar, salvarPrompt } from "./actions";

const VAZIO: Resposta = {};

const CAMPO =
	"w-full rounded-sm border border-hairline bg-surface-soft px-md py-sm text-body-sm text-ink";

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

/** Cadastra um link. O worker lê em seguida; esta tela só enfileira. */
export function AdicionarLink() {
	const [resposta, aoAdicionar, rodando] = useActionState(adicionarLink, VAZIO);

	return (
		<form action={aoAdicionar} className="flex max-w-[620px] flex-col gap-sm">
			<input name="titulo" placeholder="Protocolo de microagulhamento" className={CAMPO} required />
			<input
				name="url"
				type="url"
				placeholder="https://…"
				inputMode="url"
				className={CAMPO}
				required
			/>
			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={rodando}
					className="rounded-full bg-primary px-xl py-sm text-caption-sm font-semibold text-on-primary disabled:opacity-40"
				>
					{rodando ? "Enfileirando…" : "Adicionar link"}
				</button>
				<Aviso resposta={resposta} />
			</div>
		</form>
	);
}

/** O prompt-mestre. Passa pelo classificador como qualquer outra fonte. */
export function PromptMestre({ atual }: { atual: string | null }) {
	const [resposta, aoSalvar, rodando] = useActionState(salvarPrompt, VAZIO);

	return (
		<form action={aoSalvar} className="flex max-w-[620px] flex-col gap-sm">
			<textarea
				name="corpo"
				rows={5}
				defaultValue={atual ?? ""}
				placeholder="Falamos de forma direta, sem prometer resultado."
				className={`${CAMPO} resize-y`}
				required
			/>
			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={rodando}
					className="rounded-full bg-primary px-xl py-sm text-caption-sm font-semibold text-on-primary disabled:opacity-40"
				>
					{rodando ? "Enfileirando…" : atual ? "Substituir" : "Salvar"}
				</button>
				<Aviso resposta={resposta} />
			</div>
		</form>
	);
}

function Aviso({ resposta }: { resposta: Resposta }) {
	if (resposta.erro) {
		return (
			<span role="alert" className="text-caption-sm text-error">
				{resposta.erro}
			</span>
		);
	}
	if (resposta.feito) {
		return (
			<span role="status" className="text-caption-sm text-muted">
				{resposta.feito}
			</span>
		);
	}
	return null;
}
