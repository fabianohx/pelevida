"use client";

import type { Campo, MomentoDaFoto } from "@pelevia/core";
import { useActionState, useId, useState } from "react";
import { marcarFeito, type Resposta, registrarFalta, salvarProntuario } from "../actions";

/**
 * O formulário do atendimento.
 *
 * Uma coluna, campos grandes, dois botões no fim. A tela é usada em pé, com a
 * cliente esperando — qualquer coisa que exija mirar é uma coisa que vai ser
 * feita errado ou não vai ser feita.
 */

const VAZIO: Resposta = {};

export function Acoes({ appointmentId, concluido }: { appointmentId: string; concluido: boolean }) {
	const [feito, aoConcluir, concluindo] = useActionState(marcarFeito, VAZIO);
	const [falta, aoFaltar, faltando] = useActionState(registrarFalta, VAZIO);
	const resposta = feito.erro || falta.erro ? { erro: feito.erro ?? falta.erro } : {};

	if (concluido) {
		return <p className="m-0 text-body-sm text-muted">Atendimento já registrado.</p>;
	}

	return (
		<div className="flex flex-col gap-sm">
			<div className="flex gap-sm">
				<form action={aoConcluir} className="flex-1">
					<input type="hidden" name="appointmentId" value={appointmentId} />
					<button type="submit" disabled={concluindo} className={PRIMARIO}>
						{concluindo ? "Registrando…" : "Marcar como feito"}
					</button>
				</form>
				<form action={aoFaltar}>
					<input type="hidden" name="appointmentId" value={appointmentId} />
					<button type="submit" disabled={faltando} className={SECUNDARIO}>
						Faltou
					</button>
				</form>
			</div>
			<Aviso resposta={resposta} />
		</div>
	);
}

export function Prontuario({
	appointmentId,
	categoria,
	campos,
}: {
	appointmentId: string;
	categoria: string | null;
	campos: readonly Campo[];
}) {
	const [resposta, aoSalvar, salvando] = useActionState(salvarProntuario, VAZIO);

	return (
		<form action={aoSalvar} className="flex flex-col gap-lg">
			<input type="hidden" name="appointmentId" value={appointmentId} />
			<input type="hidden" name="categoria" value={categoria ?? ""} />

			{campos.map((campo) => (
				<CampoDoModelo key={campo.nome} campo={campo} />
			))}

			<div className="flex flex-col gap-md">
				<Camera momento="antes" rotulo="Foto de antes" />
				<Camera momento="depois" rotulo="Foto de depois" />
			</div>

			<button type="submit" disabled={salvando} className={PRIMARIO}>
				{salvando ? "Salvando…" : "Salvar anotação"}
			</button>
			<Aviso resposta={resposta} />
		</form>
	);
}

function CampoDoModelo({ campo }: { campo: Campo }) {
	const id = useId();
	const rotulo = campo.unidade ? `${campo.rotulo} (${campo.unidade})` : campo.rotulo;

	return (
		<div className="flex flex-col gap-xs">
			<label htmlFor={id} className="text-caption-sm text-muted">
				{rotulo}
				{campo.obrigatorio ? "" : " · opcional"}
			</label>
			{campo.tipo === "texto" && campo.nome !== "lote" && campo.nome !== "produto" ? (
				<textarea id={id} name={`campo.${campo.nome}`} rows={2} className={ENTRADA} />
			) : (
				<input
					id={id}
					name={`campo.${campo.nome}`}
					type={tipoHtml(campo)}
					/**
					 * `inputMode="decimal"` abre o teclado numérico com vírgula no
					 * celular. Sem isso, digitar uma dose exige trocar de teclado —
					 * três toques a mais, de luva.
					 */
					inputMode={campo.tipo === "numero" ? "decimal" : undefined}
					className={ENTRADA}
				/>
			)}
		</div>
	);
}

function tipoHtml(campo: Campo): string {
	if (campo.tipo === "data") return "date";
	if (campo.tipo === "numero") return "text";
	return "text";
}

/**
 * A captura da foto.
 *
 * `<input type="file" capture>` e **não** `getUserMedia`. O motivo é o
 * aparelho: no iPhone, `getUserMedia` dentro de um app instalado na home
 * historicamente falha ou pede permissão de novo a cada abertura, enquanto
 * `capture` abre a câmera nativa — a mesma que a profissional já sabe usar,
 * com foco e flash dela. `capture` também deixa escolher da galeria quando a
 * foto de antes foi tirada há uma hora, que é o caso real.
 */
function Camera({ momento, rotulo }: { momento: MomentoDaFoto; rotulo: string }) {
	const id = useId();
	const [nomes, setNomes] = useState<string[]>([]);

	return (
		<div className="flex flex-col gap-xs">
			<label htmlFor={id} className="text-caption-sm text-muted">
				{rotulo} · opcional
			</label>
			<input
				id={id}
				name={`foto.${momento}`}
				type="file"
				accept="image/*"
				capture="environment"
				multiple
				onChange={(e) => setNomes(Array.from(e.target.files ?? []).map((f) => f.name))}
				className="text-body-sm file:mr-md file:min-h-[44px] file:rounded-full file:border file:border-hairline file:bg-surface-card file:px-lg file:text-caption-sm"
			/>
			{nomes.length > 0 && (
				<span className="text-caption-sm text-muted">
					{nomes.length === 1 ? "1 foto selecionada" : `${nomes.length} fotos selecionadas`}
				</span>
			)}
		</div>
	);
}

function Aviso({ resposta }: { resposta: Resposta }) {
	if (resposta.erro) {
		return (
			<p role="alert" className="m-0 text-body-sm text-error">
				{resposta.erro}
			</p>
		);
	}
	if (resposta.feito) {
		return (
			<p role="status" className="m-0 text-body-sm text-muted">
				{resposta.feito}
			</p>
		);
	}
	return null;
}

const PRIMARIO =
	"w-full rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60";
const SECUNDARIO =
	"rounded-md border border-hairline bg-surface-card px-lg py-md text-body-sm text-ink disabled:opacity-60";
const ENTRADA =
	"w-full rounded-sm border border-hairline bg-surface-card px-md py-sm text-body-sm text-ink";
