"use client";

import { useActionState, useState } from "react";
import { confirmarRemarcacao, perguntar, type Resposta } from "./actions";

/**
 * A caixa de pergunta, na barra de topo.
 *
 * É a assinatura visual do sistema — pílula com o orbe Rausch — e é o único
 * lugar do app onde a cor da marca aparece sem ser um botão de ação. Atalho
 * para o que a recepção faz vinte vezes por dia; não é a porta de entrada, e
 * por isso abre para baixo em vez de ocupar o meio da tela.
 *
 * Quando a resposta é uma **proposta**, aparece um botão. Nunca acontece nada
 * antes desse botão.
 */
export function Atalho() {
	const [resposta, perguntarAction, perguntando] = useActionState<Resposta | null, FormData>(
		perguntar,
		null,
	);
	const [confirmado, confirmarAction, confirmando] = useActionState<Resposta | null, FormData>(
		confirmarRemarcacao,
		null,
	);
	const [aberto, setAberto] = useState(false);

	const mostrar = confirmado ?? resposta;

	return (
		<div className="relative ml-auto flex-[0_1_380px] min-w-0">
			<button
				type="button"
				onClick={() => setAberto((a) => !a)}
				aria-expanded={aberto}
				className="flex h-[56px] w-full items-center gap-sm rounded-full border border-hairline
				           bg-canvas pl-lg pr-sm text-left shadow-card transition-shadow
				           hover:shadow-lift"
			>
				<span className="flex min-w-0 flex-col">
					<b className="text-tag font-bold uppercase leading-[1.25] tracking-[0.32px] text-ink">
						Perguntar
					</b>
					<span className="truncate text-caption-sm leading-[1.23] text-muted">
						Receita, agenda, uma cliente
					</span>
				</span>
				<span
					className="ml-auto flex h-[40px] w-[40px] flex-none items-center justify-center
					           rounded-full bg-primary text-on-primary"
					aria-hidden="true"
				>
					<svg
						aria-hidden="true"
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2.2"
					>
						<circle cx="11" cy="11" r="7" />
						<path d="m20 20-3.5-3.5" strokeLinecap="round" />
					</svg>
				</span>
			</button>

			{aberto ? (
				<div
					className="absolute right-0 top-[calc(100%+8px)] z-30 w-[min(460px,calc(100vw-3rem))]
					           rounded-md border border-hairline bg-canvas p-lg shadow-card"
				>
					{mostrar ? (
						<div className="mb-md">
							<p className="text-body-sm text-ink m-0">{mostrar.texto}</p>
							{mostrar.conta ? (
								<p className="text-caption-sm text-muted m-0 mt-xxs">{mostrar.conta}</p>
							) : null}
							{mostrar.ondeFazer ? (
								<p className="text-caption-sm text-muted m-0 mt-xxs">
									Faça em <strong className="font-medium text-ink">{mostrar.ondeFazer}</strong>.
								</p>
							) : null}
							{mostrar.sugestoes ? (
								<ul className="list-none m-0 mt-sm p-0 flex flex-col gap-xxs">
									{mostrar.sugestoes.map((s) => (
										<li key={s} className="text-caption-sm text-muted">
											{s}
										</li>
									))}
								</ul>
							) : null}

							{/*
							  O segundo clique. Nada foi escrito até aqui: a proposta é
							  só texto e dois campos escondidos com o que ela moveria.
							*/}
							{mostrar.proposta && !confirmado ? (
								<form action={confirmarAction} className="mt-md flex gap-sm">
									<input
										type="hidden"
										name="appointmentId"
										value={mostrar.proposta.appointmentId}
									/>
									<input type="hidden" name="deISO" value={mostrar.proposta.deISO} />
									<input type="hidden" name="paraISO" value={mostrar.proposta.paraISO} />
									<button
										type="submit"
										disabled={confirmando}
										className="h-row-compact px-base rounded-sm bg-primary text-on-primary text-body-sm
										           disabled:opacity-60"
									>
										Sim, remarcar
									</button>
								</form>
							) : null}
						</div>
					) : null}

					<form action={perguntarAction} className="flex gap-sm">
						<input
							name="pergunta"
							placeholder="Quanto entrou esse mês?"
							autoComplete="off"
							className="flex-1 h-row-compact px-base border border-hairline rounded-sm text-body-sm
							           hover:border-border-strong focus:border-ink outline-none"
						/>
						<button
							type="submit"
							disabled={perguntando}
							className="h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink
							           hover:border-border-strong disabled:text-muted-soft transition-colors"
						>
							Perguntar
						</button>
					</form>
				</div>
			) : null}
		</div>
	);
}
