"use client";

import { useState, useTransition } from "react";
import { pedidoDeAcesso, pedidoDeExclusao, pedidoDePortabilidade, type Resultado } from "./actions";

interface Cliente {
	id: string;
	nome: string;
	anonimizada: boolean;
}

const BOTAO =
	"h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink " +
	"hover:border-border-strong disabled:text-muted-soft transition-colors";

export function Pedidos({ clientes }: { clientes: Cliente[] }) {
	const [id, setId] = useState(clientes[0]?.id ?? "");
	const [resultado, setResultado] = useState<Resultado | null>(null);
	const [confirmando, setConfirmando] = useState(false);
	const [pendente, iniciar] = useTransition();

	const rodar = (fn: (id: string) => Promise<Resultado>) => {
		setConfirmando(false);
		iniciar(async () => setResultado(await fn(id)));
	};

	const escolhida = clientes.find((c) => c.id === id);

	return (
		<section className="mt-lg border border-hairline-soft rounded-md p-lg max-w-[720px]">
			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Titular</span>
				<select
					value={id}
					onChange={(e) => {
						setId(e.target.value);
						setResultado(null);
						setConfirmando(false);
					}}
					className="h-row-compact px-base border border-hairline rounded-sm text-body-sm
					           hover:border-border-strong focus:border-ink outline-none"
				>
					{clientes.map((c) => (
						<option key={c.id} value={c.id}>
							{c.nome}
							{c.anonimizada ? " · já anonimizada" : ""}
						</option>
					))}
				</select>
			</label>

			<div className="flex flex-wrap gap-sm mt-base">
				<button
					type="button"
					disabled={pendente || !id}
					onClick={() => rodar((x) => pedidoDeAcesso(x))}
					className={BOTAO}
				>
					Acesso
				</button>
				<button
					type="button"
					disabled={pendente || !id}
					onClick={() => rodar(pedidoDePortabilidade)}
					className={BOTAO}
				>
					Portabilidade
				</button>

				{/* Exclusão é irreversível, então pede um segundo clique. */}
				{confirmando ? (
					<button
						type="button"
						disabled={pendente}
						onClick={() => rodar(pedidoDeExclusao)}
						className="h-row-compact px-base rounded-sm bg-error text-on-dark text-body-sm
						           font-medium hover:bg-error-hover transition-colors"
					>
						Confirmar exclusão de {escolhida?.nome}
					</button>
				) : (
					<button
						type="button"
						disabled={pendente || !id || escolhida?.anonimizada}
						onClick={() => setConfirmando(true)}
						className={`${BOTAO} text-error border-error`}
					>
						Excluir
					</button>
				)}
			</div>

			{resultado ? (
				<div className="mt-base border-t border-hairline-soft pt-base">
					<span className="block text-micro text-muted tabular-nums">
						Protocolo {resultado.protocolo}
					</span>
					<p className="text-body-sm text-ink-body mt-xs m-0">{resultado.mensagem}</p>
				</div>
			) : null}
		</section>
	);
}
