"use client";

import { useRouter, useSearchParams } from "next/navigation";

/**
 * O período, na URL.
 *
 * Na URL e não em estado de componente: um relatório é feito para ser mandado.
 * "Olha o mês passado" vira um link, e quem abre vê exatamente o mesmo recorte
 * — sem "clica em 30 dias e depois muda a data inicial".
 */
export function Periodo({ de, ate }: { de: string; ate: string }) {
	const router = useRouter();
	const params = useSearchParams();

	const ir = (chave: "de" | "ate", valor: string) => {
		const p = new URLSearchParams(params.toString());
		p.set(chave, valor);
		router.push(`/relatorios?${p.toString()}`);
	};

	const atalho = (dias: number) => {
		const fim = new Date();
		const inicio = new Date(fim.getTime() - (dias - 1) * 24 * 60 * 60 * 1000);
		router.push(
			`/relatorios?de=${inicio.toISOString().slice(0, 10)}&ate=${fim.toISOString().slice(0, 10)}`,
		);
	};

	const CAMPO =
		"h-row-compact px-sm border border-hairline rounded-sm text-caption-sm " +
		"hover:border-border-strong focus:border-ink outline-none";
	const BOTAO =
		"h-row-compact px-base rounded-sm border border-hairline text-caption-sm text-ink " +
		"hover:border-border-strong transition-colors";

	return (
		<div className="flex flex-wrap items-center gap-sm mt-md">
			<input type="date" value={de} onChange={(e) => ir("de", e.target.value)} className={CAMPO} />
			<span className="text-caption-sm text-muted">até</span>
			<input
				type="date"
				value={ate}
				onChange={(e) => ir("ate", e.target.value)}
				className={CAMPO}
			/>
			<button type="button" onClick={() => atalho(7)} className={BOTAO}>
				7 dias
			</button>
			<button type="button" onClick={() => atalho(30)} className={BOTAO}>
				30 dias
			</button>
			<button type="button" onClick={() => atalho(90)} className={BOTAO}>
				90 dias
			</button>
		</div>
	);
}
