"use client";

import { useOptimistic, useState, useTransition } from "react";
import { escolherAgenteDoCanal, ligarAgenteDoCanal } from "./actions";

/**
 * Quem responde neste número, e o interruptor de quem responde.
 *
 * Duas decisões separadas, e a separação é o ponto: **qual** agente atende é uma
 * escolha entre vários; **se** ele atende é um interruptor. Juntas num controle
 * só, trocar de agente ligaria o novo sem ninguém ter pedido.
 *
 * **`useOptimistic`, e não `useState`.** A verdade é do servidor: a ação grava e
 * revalida o casco, e a prop volta com o valor de lá. Um `useState` inicializado
 * pela prop vira uma segunda fonte que o React preserva entre renders — se a
 * gravação falhar, ou se outra aba trocar o agente, a tela continua dizendo o
 * que ela mesma achou da última vez.
 */

export interface AgenteNaEscolha {
	id: string;
	nome: string;
	ligado: boolean;
	atendeCanal: boolean;
}

export function QuemAtende({
	frota,
	conectado,
}: {
	frota: readonly AgenteNaEscolha[];
	conectado: boolean;
}) {
	const [escolhido, prever] = useOptimistic(frota.find((a) => a.atendeCanal)?.id ?? null);
	const [trocando, comecarTroca] = useTransition();
	/**
	 * As duas ações devolvem `{ erro }`, e ele precisa aparecer. Descartado, uma
	 * troca recusada — agente apagado noutra aba — só desfazia o valor otimista
	 * na revalidação seguinte: o rádio voltava sozinho para o anterior e nada
	 * na tela dizia por quê.
	 */
	const [erro, setErro] = useState("");

	const atende = frota.find((a) => a.id === escolhido) ?? null;

	return (
		<div className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg">
			<div className="flex flex-col gap-xs">
				<span className="text-body-sm font-medium text-ink">Quem responde neste número</span>
				<p className="m-0 text-caption-sm text-muted">
					Um agente por número. O motor noturno sai pelo mesmo canal, com a mesma rampa e a mesma
					lista de quem pediu para sair.
				</p>
			</div>

			{frota.length === 0 ? (
				<p className="m-0 text-body-sm text-muted">
					Nenhum agente criado ainda. Nada responde enquanto não houver um.
				</p>
			) : (
				<ul className="m-0 flex list-none flex-col gap-xxs p-0">
					{frota.map((a) => (
						<li key={a.id}>
							<label
								className={`flex cursor-pointer items-center gap-md rounded-sm px-md py-sm
								            transition-colors ${
															a.id === escolhido ? "bg-surface-soft" : "hover:bg-surface-soft"
														}`}
							>
								<input
									type="radio"
									name="quem-atende"
									checked={a.id === escolhido}
									disabled={trocando}
									onChange={() =>
										comecarTroca(async () => {
											prever(a.id);
											setErro("");
											setErro((await escolherAgenteDoCanal(a.id)).erro ?? "");
										})
									}
									className="accent-primary"
								/>
								<span className="min-w-0 flex-1 truncate text-body-sm text-ink">{a.nome}</span>
								{a.id === escolhido && (
									<span className="text-caption-sm text-muted">
										{a.ligado ? "ligado" : "desligado"}
									</span>
								)}
							</label>
						</li>
					))}
				</ul>
			)}

			{erro && (
				<span role="alert" className="text-caption-sm text-error">
					{erro}
				</span>
			)}

			{atende && <Interruptor agente={atende} conectado={conectado} />}
		</div>
	);
}

/**
 * O texto do botão diz o que vai acontecer, não o estado atual: "Ligar" num
 * sistema desligado é mais claro do que uma caixa desmarcada, que obriga a
 * pessoa a inferir.
 */
function Interruptor({ agente, conectado }: { agente: AgenteNaEscolha; conectado: boolean }) {
	const [ligado, prever] = useOptimistic(agente.ligado);
	const [salvando, comecar] = useTransition();
	const [erro, setErro] = useState("");

	return (
		<div className="flex flex-col gap-sm border-t border-hairline-soft pt-md">
			<div className="flex flex-wrap items-center justify-between gap-md">
				<span className="text-body-sm text-ink">
					{agente.nome} está {ligado ? "ligado" : "desligado"}
				</span>
				<button
					type="button"
					disabled={salvando}
					onClick={() =>
						comecar(async () => {
							prever(!ligado);
							setErro("");
							setErro((await ligarAgenteDoCanal(agente.id, !ligado)).erro ?? "");
						})
					}
					className={`rounded-md px-lg py-md text-body-sm font-medium transition-colors
					            disabled:opacity-60 ${
												ligado
													? "border border-hairline text-muted hover:border-border-strong hover:text-ink"
													: "bg-primary text-on-primary hover:bg-primary-active"
											}`}
				>
					{salvando ? "…" : ligado ? "Desligar" : "Ligar"}
				</button>
			</div>

			{erro && (
				<span role="alert" className="text-caption-sm text-error">
					{erro}
				</span>
			)}

			<p className="m-0 text-caption-sm text-muted">
				{ligado
					? conectado
						? "Mensagem que chegar no número conectado vira resposta dele, dentro dos limites da plataforma."
						: "Ligado, mas não há número conectado: nada chega até ele. Conecte um WhatsApp abaixo."
					: "Desligado, ele não responde ninguém. O ensaio e a configuração continuam funcionando."}
			</p>
		</div>
	);
}
