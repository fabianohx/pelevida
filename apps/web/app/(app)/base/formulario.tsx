"use client";

import { useActionState } from "react";
import {
	adicionarFaq,
	adicionarLink,
	enviarDocumento,
	type Resposta,
	reindexar,
	salvarPrompt,
} from "./actions";

const VAZIO: Resposta = {};

const CAMPO =
	"w-full rounded-sm border border-hairline bg-surface-soft px-md py-sm text-body-sm text-ink";

export function Reindexar({
	sourceId,
	desabilitado,
	agentId,
}: {
	sourceId: string;
	desabilitado: boolean;
	agentId?: string;
}) {
	const [resposta, aoReindexar, rodando] = useActionState(reindexar, VAZIO);

	return (
		<form action={aoReindexar} className="flex items-center gap-sm">
			{/* Vazio é a camada da clínica; preenchido, a camada privada deste agente. */}
			{agentId ? <input type="hidden" name="agentId" value={agentId} /> : null}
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

/**
 * Sobe um arquivo. O worker extrai o texto em seguida; esta tela só grava.
 *
 * O `accept` lista os tipos que sabemos ler, e é conveniência, não validação: o
 * navegador aceita qualquer coisa se a pessoa insistir, e a conferência de
 * verdade está na ação e no worker.
 */
export function EnviarDocumento({ agentId }: { agentId?: string }) {
	const [resposta, aoEnviar, rodando] = useActionState(enviarDocumento, VAZIO);

	return (
		<form action={aoEnviar} className="flex max-w-[620px] flex-col gap-sm">
			{/* Vazio é a camada da clínica; preenchido, a camada privada deste agente. */}
			{agentId ? <input type="hidden" name="agentId" value={agentId} /> : null}
			<input name="titulo" placeholder="Tabela de preços 2026" className={CAMPO} required />
			<input
				name="arquivo"
				type="file"
				accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
				className={`${CAMPO} file:mr-md file:rounded-full file:border-0 file:bg-surface-soft file:px-md file:py-xs file:text-caption-sm file:text-ink`}
				required
			/>
			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={rodando}
					className="rounded-full bg-primary px-xl py-sm text-caption-sm font-semibold text-on-primary disabled:opacity-40"
				>
					{rodando ? "Enviando…" : "Enviar documento"}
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
			<p className="mt-0 text-caption-sm text-muted">
				PDF, Word (.docx), texto ou markdown, até 20 MB. O texto é lido e classificado antes de
				ficar disponível para os agentes.
			</p>
		</form>
	);
}

/** Cadastra um link. O worker lê em seguida; esta tela só enfileira. */
export function AdicionarLink({ agentId }: { agentId?: string }) {
	const [resposta, aoAdicionar, rodando] = useActionState(adicionarLink, VAZIO);

	return (
		<form action={aoAdicionar} className="flex max-w-[620px] flex-col gap-sm">
			{/* Vazio é a camada da clínica; preenchido, a camada privada deste agente. */}
			{agentId ? <input type="hidden" name="agentId" value={agentId} /> : null}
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

/**
 * Uma pergunta frequente, com a resposta que a clínica quer que seja dada.
 *
 * O cadastro mais direto do acervo, e o que responde a maior parte do que uma
 * cliente escreve. As outras espécies pedem um arquivo ou um endereço; esta
 * pede o que a dona já sabe de cor.
 *
 * A resposta é `textarea` e a pergunta é `input` porque é assim que elas são:
 * a cliente pergunta em uma linha, e quem responde às vezes precisa de três.
 */
export function AdicionarFaq({ agentId }: { agentId?: string }) {
	const [resposta, aoAdicionar, rodando] = useActionState(adicionarFaq, VAZIO);

	return (
		<form action={aoAdicionar} className="flex max-w-[620px] flex-col gap-sm">
			{/* Vazio é a camada da clínica; preenchido, a camada privada deste agente. */}
			{agentId ? <input type="hidden" name="agentId" value={agentId} /> : null}
			<input
				name="pergunta"
				placeholder="Como a cliente pergunta: “vocês abrem sábado?”"
				className={CAMPO}
				required
			/>
			<textarea
				name="resposta"
				rows={3}
				placeholder="A resposta que você quer que seja dada."
				className={`${CAMPO} resize-y`}
				required
			/>
			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={rodando}
					className="rounded-full bg-primary px-xl py-sm text-caption-sm font-semibold text-on-primary disabled:opacity-40"
				>
					{rodando ? "Cadastrando…" : "Cadastrar pergunta"}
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
