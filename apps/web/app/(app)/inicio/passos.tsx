"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmar, type Resposta, semear } from "./actions";

const BOTAO =
	"h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink " +
	"hover:border-border-strong disabled:text-muted-soft transition-colors";
const CAMPO =
	"h-row-compact px-sm border border-hairline rounded-sm text-caption-sm w-[90px] " +
	"hover:border-border-strong focus:border-ink outline-none tabular-nums";

const VAZIO: Resposta = {};

export function Semear() {
	const [r, setR] = useState<Resposta | null>(null);
	const [pendente, iniciar] = useTransition();

	return (
		<div className="mt-base">
			<button
				type="button"
				disabled={pendente}
				onClick={() => iniciar(async () => setR(await semear()))}
				className={BOTAO}
			>
				Cadastrar os serviços comuns
			</button>
			{r?.feito ? <p className="text-caption-sm text-ink-body mt-sm">{r.feito}</p> : null}
			{r?.erro ? <p className="text-caption-sm text-muted mt-sm">{r.erro}</p> : null}
		</div>
	);
}

export interface LinhaDeRevisao {
	id: string;
	nome: string;
	categoria: string | null;
	intervaloDias: number | null;
	fonte: string;
	preco: string;
	precoFormatado: string;
}

const ORIGEM: Record<string, string> = {
	clinical: "do próprio procedimento — muda pouco entre clínicas",
	market: "hábito de mercado — é o que mais vale ajustar",
	clinic: "decidido por esta clínica",
};

export function Revisao({ servicos }: { servicos: LinhaDeRevisao[] }) {
	return (
		<table className="w-full border-collapse mt-md">
			<thead>
				<tr className="border-b border-hairline">
					<th className="text-left text-micro text-muted font-medium py-sm">Serviço</th>
					<th className="text-left text-micro text-muted font-medium py-sm">Retorno</th>
					<th className="text-left text-micro text-muted font-medium py-sm">Preço</th>
					<th className="py-sm" />
				</tr>
			</thead>
			<tbody>
				{servicos.map((s) => (
					<Linha key={s.id} s={s} />
				))}
			</tbody>
		</table>
	);
}

function Linha({ s }: { s: LinhaDeRevisao }) {
	const [r, agir, pendente] = useActionState(confirmar, VAZIO);

	return (
		<tr className="border-b border-hairline-soft align-top">
			<td className="py-md text-body-sm text-ink">
				{s.nome}
				<span className="block text-micro text-muted">
					{s.categoria ?? "sem categoria"} · {ORIGEM[s.fonte] ?? s.fonte}
				</span>
			</td>
			<td colSpan={3} className="py-md">
				<form action={agir} className="flex items-center gap-sm flex-wrap">
					<input type="hidden" name="id" value={s.id} />
					<label className="flex items-center gap-xs">
						<input
							name="dias"
							defaultValue={s.intervaloDias ?? ""}
							placeholder="sem ciclo"
							className={CAMPO}
						/>
						<span className="text-micro text-muted">dias</span>
					</label>
					<label className="flex items-center gap-xs">
						<span className="text-micro text-muted">R$</span>
						<input name="reais" defaultValue={s.preco} className={CAMPO} />
					</label>
					<button type="submit" disabled={pendente} className={BOTAO}>
						Confirmar
					</button>
					{r.erro ? <span className="text-caption-sm text-error">{r.erro}</span> : null}
					{r.feito ? <span className="text-caption-sm text-muted">{r.feito}</span> : null}
				</form>
			</td>
		</tr>
	);
}

/**
 * O botão de export.
 *
 * `fetch` e não `<a download>`: a rota é `POST` de propósito — um `GET` pode
 * ser pré-carregado pelo navegador, entrar no histórico e ser servido de cache,
 * e o que ele devolve é a clínica inteira.
 */
export function Baixar() {
	const [estado, setEstado] = useState<"parado" | "baixando" | "erro">("parado");

	const baixar = async () => {
		setEstado("baixando");
		try {
			const r = await fetch("/api/export", { method: "POST" });
			if (!r.ok) throw new Error(String(r.status));

			const blob = await r.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = `pelevia-${new Date().toISOString().slice(0, 10)}.json`;
			a.click();
			URL.revokeObjectURL(url);
			setEstado("parado");
		} catch {
			setEstado("erro");
		}
	};

	return (
		<div className="mt-base">
			<button type="button" onClick={baixar} disabled={estado === "baixando"} className={BOTAO}>
				{estado === "baixando" ? "Preparando…" : "Baixar tudo"}
			</button>
			{estado === "erro" ? (
				<p className="text-caption-sm text-error mt-sm">
					Não deu para gerar o arquivo agora. Tente de novo.
				</p>
			) : null}
		</div>
	);
}
