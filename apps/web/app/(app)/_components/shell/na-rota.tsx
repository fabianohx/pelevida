"use client";

import type { ContadoresDaShell } from "@pelevia/core/browser";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ItemDoTrilho, itemDaRota, subtitulo } from "../../../../lib/trilho";

/**
 * As duas únicas peças da moldura que precisam saber a rota corrente.
 *
 * Ficam sozinhas neste arquivo de propósito. A shell inteira já foi
 * `"use client"`, e isso mandava o seletor de clínica, o rodapé e o cálculo de
 * iniciais para o navegador — cem linhas de JSX puro baixadas e hidratadas a
 * cada navegação para marcar qual item está aceso.
 */

/** O item do trilho, aceso quando a rota é a dele. */
export function ItemDoMenu({
	item,
	contadores,
}: {
	item: ItemDoTrilho;
	contadores: ContadoresDaShell;
}) {
	const aqui = itemDaRota(usePathname())?.href === item.href;
	const contador = item.contador ? contadores[item.contador] : 0;

	return (
		<Link
			href={item.href}
			aria-current={aqui ? "page" : undefined}
			className={`flex w-full items-center gap-md rounded-sm p-md text-title leading-[1.25]
			            no-underline transition-colors ${
										aqui
											? "bg-surface-strong font-semibold text-ink"
											: "font-medium text-muted hover:bg-surface-soft hover:text-ink"
									}`}
		>
			{item.rotulo}
			{contador > 0 ? (
				<em
					className={`ml-auto inline-flex h-[20px] min-w-[20px] items-center justify-center
					            rounded-full px-[6px] text-badge font-semibold not-italic ${
												aqui ? "bg-primary text-on-primary" : "bg-surface-strong text-muted"
											}`}
				>
					{contador}
				</em>
			) : null}
		</Link>
	);
}

/** Onde a pessoa está, e o que a tela tem agora. */
export function Contexto({ contadores }: { contadores: ContadoresDaShell }) {
	const atual = itemDaRota(usePathname());
	const sub = subtitulo(atual, contadores);

	return (
		<div className="min-w-0">
			<b className="block text-display-sm font-semibold leading-[1.2] tracking-[-0.18px]">
				{atual?.rotulo ?? "Pelevia"}
			</b>
			{sub ? <span className="text-body-sm text-muted">{sub}</span> : null}
		</div>
	);
}
