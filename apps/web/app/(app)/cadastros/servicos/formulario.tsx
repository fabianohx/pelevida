"use client";

import { useActionState } from "react";
import { type EstadoForm, salvarServico } from "../actions";

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";

export function FormularioServico() {
	const [estado, acao, pendente] = useActionState<EstadoForm, FormData>(salvarServico, {});

	return (
		<form
			action={acao}
			key={estado.ok ? "limpo" : "editando"}
			className="border border-hairline-soft rounded-md p-lg flex flex-col gap-md"
		>
			<h2 className="text-title font-medium text-ink m-0">Novo serviço</h2>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Nome interno</span>
				<input name="name" required placeholder="TOXINA BOTULINICA (APLIC)" className={CAMPO} />
				{estado.erros?.name ? (
					<span className="text-micro text-error">{estado.erros.name}</span>
				) : null}
			</label>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Como a cliente lê</span>
				<input name="displayName" placeholder="Botox" className={CAMPO} />
				<span className="text-micro text-muted">
					É este nome que entra na mensagem. Vazio, usa o interno.
				</span>
			</label>

			<div className="grid grid-cols-2 gap-md">
				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Duração (min)</span>
					<input name="durationMinutes" type="number" min={5} defaultValue={60} className={CAMPO} />
				</label>
				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Preço (R$)</span>
					<input name="price" inputMode="decimal" placeholder="1200,00" className={CAMPO} />
				</label>
			</div>

			<div className="grid grid-cols-2 gap-md">
				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Retorno (dias)</span>
					<input name="returnIntervalDays" type="number" min={1} className={CAMPO} />
					<span className="text-micro text-muted">Vazio = sem ciclo.</span>
				</label>
				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Fonte do intervalo</span>
					<select name="intervalSource" defaultValue="clinic" className={CAMPO}>
						<option value="clinical">Clínica (bula/protocolo)</option>
						<option value="market">Prática de mercado</option>
						<option value="clinic">Definido aqui</option>
					</select>
				</label>
			</div>

			<fieldset className="flex flex-col gap-xs border-0 p-0 m-0">
				<legend className="text-caption-sm text-ink font-medium p-0">Privacidade</legend>
				<label className="flex items-center gap-sm text-caption-sm text-ink-body">
					<input type="radio" name="privacyClass" value="public" defaultChecked />
					Pode ser citado na mensagem
				</label>
				<label className="flex items-center gap-sm text-caption-sm text-ink-body">
					<input type="radio" name="privacyClass" value="sensitive" />
					Sensível — nunca citar
				</label>
				<span className="text-micro text-muted">
					Medicamento, gordura, emagrecimento e região íntima são sensíveis. Mensagem de WhatsApp
					aparece na tela de bloqueio e pode ser lida por outra pessoa.
				</span>
			</fieldset>

			<button
				type="submit"
				disabled={pendente}
				className="h-row-compact rounded-sm bg-primary text-on-primary text-body-sm font-medium
				           hover:bg-primary-active disabled:bg-primary-disabled transition-colors"
			>
				{pendente ? "Salvando…" : "Cadastrar"}
			</button>

			{estado.ok ? <p className="text-micro text-ink-body">Cadastrado.</p> : null}
		</form>
	);
}
