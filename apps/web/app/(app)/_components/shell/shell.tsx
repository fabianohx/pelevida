import type { ContadoresDaShell } from "@pelevia/core";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { Atalho } from "../ask/atalho";
import type { GrupoDoTrilho } from "./modelo";
import { Contexto, ItemDoMenu } from "./na-rota";

/**
 * O esqueleto do app: trilho à esquerda, barra de contexto no topo.
 *
 * Componente de servidor. Só o que depende da rota corrente — o item aceso e o
 * título do topo — atravessa a fronteira, em `na-rota.tsx`. O seletor de
 * clínica, o rodapé e o cálculo de iniciais saem prontos daqui e nunca viram
 * JavaScript no navegador.
 */

export interface Identidade {
	usuario: string;
	papel: string;
	clinica: string;
	cidade: string | null;
	uf: string | null;
}

/**
 * O estado do WhatsApp, sem combinação impossível.
 *
 * Era `{ conectado: boolean | null; oficial: boolean }`, que deixava escrever
 * "nenhum canal, e ele é oficial" — e obrigava cada leitor a distinguir `null`
 * de `false` na mão.
 */
export type EstadoDoCanal =
	| { estado: "nenhum" }
	| { estado: "conectado"; oficial: boolean }
	| { estado: "fora_do_ar"; oficial: boolean };

export function Shell({
	grupos,
	contadores,
	identidade,
	canal,
	children,
}: {
	grupos: readonly GrupoDoTrilho[];
	contadores: ContadoresDaShell;
	identidade: Identidade;
	canal: EstadoDoCanal;
	children: ReactNode;
}) {
	const praca = [identidade.cidade, identidade.uf].filter(Boolean).join(" · ");

	return (
		<div className="grid grid-cols-[var(--spacing-rail)_minmax(0,1fr)] min-h-screen">
			<aside className="sticky top-0 h-screen flex flex-col border-r border-hairline-soft bg-canvas">
				{/*
				  O seletor de clínica leva para a mesma tela do login em duas
				  clínicas. Trocar de unidade sem passar por uma lista é como alguém
				  lança a venda na clínica errada.
				*/}
				<Link
					href="/clinicas"
					className="m-md flex items-center gap-md rounded-md p-md no-underline
					           transition-colors hover:bg-surface-soft"
				>
					<span
						className="flex h-[36px] w-[36px] flex-none items-center justify-center rounded-full
						           bg-primary text-body-sm font-semibold text-on-primary"
					>
						{iniciais(identidade.clinica)}
					</span>
					<span className="min-w-0">
						<b className="block truncate text-title font-semibold leading-[1.25] text-ink">
							{identidade.clinica}
						</b>
						{praca ? <span className="block text-caption-sm text-muted">{praca}</span> : null}
					</span>
					<span className="ml-auto text-micro text-muted">▾</span>
				</Link>

				<nav className="flex flex-col gap-xxs overflow-y-auto px-md py-base">
					{grupos.map((g) => (
						<Fragment key={g.titulo}>
							<span
								className="px-md pb-sm pt-lg text-tag font-bold uppercase tracking-[0.32px]
								           text-muted-soft first:pt-sm"
							>
								{g.titulo}
							</span>
							{g.itens.map((i) => (
								<ItemDoMenu key={i.href} item={i} contadores={contadores} />
							))}
						</Fragment>
					))}
				</nav>

				<div className="mt-auto flex flex-col gap-md border-t border-hairline-soft px-lg py-base">
					{/*
					  O texto fica **dentro** de um filho só. Solto no flex, cada pedaço
					  vira um item e o "fora do ar" em negrito se recusa a quebrar junto
					  com a frase — a linha embaralha assim que a largura aperta.
					*/}
					<span className="flex items-start gap-sm text-caption-sm text-muted">
						<span
							className={`mt-[5px] h-[8px] w-[8px] flex-none rounded-full ${PONTO[canal.estado]}`}
						/>
						<span className="min-w-0">
							{canal.estado === "nenhum" ? (
								"WhatsApp não conectado"
							) : (
								<>
									WhatsApp{" "}
									<b className="font-semibold text-ink">
										{canal.estado === "conectado" ? "conectado" : "fora do ar"}
									</b>{" "}
									· {canal.oficial ? "oficial" : "número da clínica"}
								</>
							)}
						</span>
					</span>

					<span className="flex items-center gap-md">
						<span
							className="flex h-[32px] w-[32px] flex-none items-center justify-center rounded-full
							           bg-ink text-caption-sm font-semibold text-on-dark"
						>
							{iniciais(identidade.usuario).slice(0, 1)}
						</span>
						<span className="min-w-0 text-caption-sm leading-[1.3]">
							<span className="block truncate text-ink">{identidade.usuario}</span>
							<span className="block text-muted">{identidade.papel}</span>
						</span>
					</span>
				</div>
			</aside>

			<div className="flex min-w-0 flex-col bg-canvas">
				<header
					className="sticky top-0 z-20 flex h-[80px] flex-none items-center gap-lg
					           border-b border-hairline-soft bg-canvas px-xl"
				>
					<Contexto contadores={contadores} />
					<Atalho />
				</header>

				<main className="p-section pt-xl">{children}</main>
			</div>
		</div>
	);
}

const PONTO: Record<EstadoDoCanal["estado"], string> = {
	nenhum: "bg-hairline",
	conectado: "bg-ink",
	fora_do_ar: "bg-error",
};

function iniciais(nome: string): string {
	const partes = nome.trim().split(/\s+/).filter(Boolean);
	const primeira = partes[0]?.[0] ?? "?";
	const ultima = partes.length > 1 ? (partes.at(-1)?.[0] ?? "") : "";
	return (primeira + ultima).toUpperCase();
}
