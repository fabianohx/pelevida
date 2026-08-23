"use client";

import { useActionState } from "react";
import { type EstadoLogin, entrar } from "../actions";

export default function Login() {
	const [estado, acao, pendente] = useActionState<EstadoLogin, FormData>(entrar, {});

	return (
		<main className="min-h-screen grid place-items-center px-lg">
			<form action={acao} className="w-full max-w-[360px] flex flex-col gap-lg">
				<div>
					<h1 className="text-display-lg font-semibold tracking-[-0.3px] m-0">Pelevia</h1>
					<p className="text-body-sm text-muted mt-xs">Entre para continuar.</p>
				</div>

				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">E-mail</span>
					<input
						name="email"
						type="email"
						autoComplete="email"
						required
						className="h-row-compact px-base border border-hairline rounded-sm text-body-sm
						           hover:border-border-strong focus:border-ink outline-none"
					/>
				</label>

				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Senha</span>
					<input
						name="senha"
						type="password"
						autoComplete="current-password"
						required
						className="h-row-compact px-base border border-hairline rounded-sm text-body-sm
						           hover:border-border-strong focus:border-ink outline-none"
					/>
				</label>

				{estado.erro ? (
					<p role="alert" className="text-caption-sm text-error">
						{estado.erro}
					</p>
				) : null}

				<button
					type="submit"
					disabled={pendente}
					className="h-row-compact rounded-sm bg-primary text-on-primary text-body-sm font-medium
					           hover:bg-primary-active disabled:bg-primary-disabled transition-colors"
				>
					{pendente ? "Entrando…" : "Entrar"}
				</button>
			</form>
		</main>
	);
}
