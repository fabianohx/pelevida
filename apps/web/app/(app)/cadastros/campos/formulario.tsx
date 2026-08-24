"use client";

import { TIPOS_DE_CAMPO_DA_CLIENTE } from "@pelevia/core/browser";
import { useActionState, useState } from "react";
import { type EstadoForm, salvarCampo } from "../actions";

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";

const ROTULO_DO_TIPO: Record<string, string> = {
	texto: "Texto curto",
	numero: "Número",
	data: "Data",
	escolha: "Escolha entre opções",
};

export interface CampoEmEdicao {
	id: string;
	rotulo: string;
	tipo: string;
	/** Uma opção por linha, que é como o textarea trabalha. */
	opcoes: string;
	obrigatorio: boolean;
	clinico: boolean;
	visivelParaAgente: boolean;
	posicao: number;
}

/**
 * Criar e editar um campo.
 *
 * O mesmo formulário para os dois. O tipo fica desabilitado na edição e a troca
 * mora em `TrocaDeTipo`, logo abaixo: ela apaga valor de ficha, e uma operação
 * que apaga dado não pode compartilhar botão com "renomear".
 */
export function FormularioCampo({
	definicao,
	podeClinico,
}: {
	definicao: CampoEmEdicao | null;
	podeClinico: boolean;
}) {
	const [estado, acao, pendente] = useActionState<EstadoForm, FormData>(salvarCampo, {});
	const [tipo, setTipo] = useState(definicao?.tipo ?? "texto");
	const editando = definicao !== null;

	return (
		<form
			action={acao}
			key={estado.ok ? "limpo" : "editando"}
			className="border border-hairline-soft rounded-md p-lg flex flex-col gap-md"
		>
			<h2 className="text-title font-medium text-ink m-0">
				{editando ? "Editar campo" : "Novo campo"}
			</h2>
			{editando ? <input type="hidden" name="id" value={definicao.id} /> : null}

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Nome do campo</span>
				<input
					name="rotulo"
					required
					defaultValue={definicao?.rotulo}
					placeholder="Tipo de pele"
					className={CAMPO}
				/>
				{estado.erros?.rotulo ? (
					<span className="text-micro text-error">{estado.erros.rotulo}</span>
				) : null}
			</label>

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Tipo</span>
				<select
					name="tipo"
					value={tipo}
					onChange={(e) => setTipo(e.target.value)}
					disabled={editando}
					className={`${CAMPO} disabled:text-muted`}
				>
					{TIPOS_DE_CAMPO_DA_CLIENTE.map((t) => (
						<option key={t} value={t}>
							{ROTULO_DO_TIPO[t]}
						</option>
					))}
				</select>
				{/*
				  Trocar o tipo mexe em todo valor já preenchido, e por isso tem tela
				  própria, com prévia. Deixá-lo aqui, entre o nome e a ordem, faria a
				  operação mais cara parecer a mais barata.
				*/}
				{editando ? (
					<span className="text-micro text-muted">
						Para trocar o tipo, use <strong className="font-medium">Trocar tipo</strong> — ele migra
						o que já está preenchido nas fichas.
					</span>
				) : null}
				{estado.erros?.tipo ? (
					<span className="text-micro text-error">{estado.erros.tipo}</span>
				) : null}
			</label>

			{tipo === "escolha" ? (
				<label className="flex flex-col gap-xs">
					<span className="text-caption-sm text-ink font-medium">Opções</span>
					<textarea
						name="opcoes"
						rows={5}
						defaultValue={definicao?.opcoes}
						placeholder={"I\nII\nIII"}
						className="px-base py-sm border border-hairline rounded-sm text-body-sm
						           hover:border-border-strong focus:border-ink outline-none resize-y"
					/>
					<span className="text-micro text-muted">Uma por linha.</span>
					{estado.erros?.opcoes ? (
						<span className="text-micro text-error">{estado.erros.opcoes}</span>
					) : null}
				</label>
			) : null}

			<label className="flex items-start gap-sm">
				<input
					name="obrigatorio"
					type="checkbox"
					defaultChecked={definicao?.obrigatorio}
					className="mt-xxs"
				/>
				<span className="text-caption-sm text-ink-body">
					Obrigatório ao salvar a ficha
					<span className="block text-micro text-muted mt-xxs">
						Fichas já cadastradas continuam como estão. A cobrança só vale na próxima vez que alguém
						salvar aquela ficha.
					</span>
				</span>
			</label>

			{/*
			  Só quem lê prontuário decide o que é dado de prontuário. A recepção não
			  vê esta caixinha, e também não vê os campos marcados com ela — então não
			  tem como desmarcar o que não alcança.
			*/}
			{podeClinico ? (
				<label className="flex items-start gap-sm">
					<input
						name="clinico"
						type="checkbox"
						defaultChecked={definicao?.clinico}
						className="mt-xxs"
					/>
					<span className="text-caption-sm text-ink-body">
						É informação clínica
						<span className="block text-micro text-muted mt-xxs">
							Fica visível só para quem já pode abrir o prontuário. A recepção não vê o campo nem na
							ficha nem na lista.
						</span>
					</span>
				</label>
			) : null}

			{/*
			  A liberação para o agente é por campo e o padrão é não liberar. Lista
			  branca: um campo novo não chega ao modelo por omissão, e quem decide
			  que ele deve chegar é a clínica.
			*/}
			<label className="flex items-start gap-sm">
				<input
					name="visivelParaAgente"
					type="checkbox"
					defaultChecked={definicao?.visivelParaAgente}
					className="mt-xxs"
				/>
				<span className="text-caption-sm text-ink-body">
					Os agentes podem usar ao escrever
					<span className="block text-micro text-muted mt-xxs">
						Entra no que o piloto automático lê para decidir o que dizer. Valor que cite tratamento
						sensível é retirado na hora, mesmo com o campo liberado.
					</span>
				</span>
			</label>
			{estado.erros?.clinico ? (
				<span className="text-micro text-error -mt-xs">{estado.erros.clinico}</span>
			) : null}

			<label className="flex flex-col gap-xs">
				<span className="text-caption-sm text-ink font-medium">Ordem</span>
				<input
					name="posicao"
					type="number"
					defaultValue={definicao?.posicao ?? 0}
					className={`${CAMPO} w-[100px]`}
				/>
				<span className="text-micro text-muted">Menor aparece primeiro.</span>
			</label>

			<div className="flex gap-sm">
				<button
					type="submit"
					disabled={pendente}
					className="h-row-compact px-lg rounded-sm bg-primary text-on-primary text-body-sm font-medium
					           hover:bg-primary-active disabled:bg-primary-disabled transition-colors"
				>
					{pendente ? "Salvando…" : editando ? "Salvar" : "Criar campo"}
				</button>
				{editando ? (
					<a
						href="/cadastros/campos"
						className="h-row-compact px-lg rounded-sm border border-hairline text-body-sm text-ink
						           flex items-center hover:border-border-strong transition-colors"
					>
						Cancelar
					</a>
				) : null}
			</div>

			{estado.erros?.form ? (
				<p className="text-micro text-error">{estado.erros.form}</p>
			) : estado.ok ? (
				<p className="text-micro text-ink-body">Salvo.</p>
			) : null}
		</form>
	);
}
