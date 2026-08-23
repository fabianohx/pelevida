"use client";

import { useActionState } from "react";
import { type EstadoForm, salvarCliente } from "../actions";

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";

export function FormularioCliente() {
	const [estado, acao, pendente] = useActionState<EstadoForm, FormData>(salvarCliente, {});

	return (
		<form
			action={acao}
			key={estado.ok ? "limpo" : "editando"}
			className="border border-hairline-soft rounded-md p-lg flex flex-col gap-md"
		>
			<h2 className="text-title font-medium text-ink m-0">Nova cliente</h2>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Nome</span>
				<input name="name" required className={CAMPO} />
				{estado.erros?.name ? (
					<span className="text-micro text-error">{estado.erros.name}</span>
				) : null}
			</label>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Telefone</span>
				<input name="phone" placeholder="(31) 99999-8888" className={CAMPO} />
				{estado.erros?.phone ? (
					<span className="text-micro text-error">{estado.erros.phone}</span>
				) : null}
			</label>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">CPF</span>
				<input name="cpf" placeholder="000.000.000-00" className={CAMPO} />
				{estado.erros?.cpf ? (
					<span className="text-micro text-error">{estado.erros.cpf}</span>
				) : null}
			</label>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Nascimento</span>
				<input name="birthDate" type="date" className={CAMPO} />
			</label>

			<label className="flex items-start gap-sm">
				<input name="consentContact" type="checkbox" className="mt-xxs" />
				<span className="text-caption-sm text-ink-body">
					Autoriza contato por WhatsApp.
					<span className="block text-micro text-muted mt-xxs">
						Sem isto, o guarda-corpo bloqueia toda mensagem para esta pessoa — inclusive confirmação
						de horário.
					</span>
				</span>
			</label>

			<button
				type="submit"
				disabled={pendente}
				className="h-row-compact rounded-sm bg-primary text-on-primary text-body-sm font-medium
				           hover:bg-primary-active disabled:bg-primary-disabled transition-colors"
			>
				{pendente ? "Salvando…" : "Cadastrar"}
			</button>

			{estado.ok ? <p className="text-micro text-ink-body">Cadastrada.</p> : null}
		</form>
	);
}
