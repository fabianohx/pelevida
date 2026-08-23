"use client";

import { useActionState, useId, useState } from "react";
import { importarPlanilha, type Resposta, registrarAjuste, registrarEntrada } from "./actions";

const VAZIO: Resposta = {};

export function Entrada({ produtos }: { produtos: ReadonlyArray<{ id: string; nome: string }> }) {
	const [resposta, aoRegistrar, salvando] = useActionState(registrarEntrada, VAZIO);
	const id = useId();

	return (
		<form action={aoRegistrar} className="flex flex-col gap-md">
			<Campo rotulo="Produto" htmlFor={`${id}-p`}>
				<select id={`${id}-p`} name="productId" className={ENTRADA} defaultValue="">
					<option value="" disabled>
						Escolha
					</option>
					{produtos.map((p) => (
						<option key={p.id} value={p.id}>
							{p.nome}
						</option>
					))}
				</select>
			</Campo>

			<Campo rotulo="Lote" htmlFor={`${id}-l`}>
				<input id={`${id}-l`} name="codigo" className={ENTRADA} />
			</Campo>

			<div className="grid grid-cols-3 gap-md">
				<Campo rotulo="Quantidade" htmlFor={`${id}-q`}>
					<input id={`${id}-q`} name="quantidade" inputMode="decimal" className={ENTRADA} />
				</Campo>
				<Campo rotulo="Validade" htmlFor={`${id}-v`}>
					{/* Vazio é insumo que não vence, não campo esquecido. */}
					<input id={`${id}-v`} name="validade" type="date" className={ENTRADA} />
				</Campo>
				<Campo rotulo="Custo unitário" htmlFor={`${id}-c`}>
					<input
						id={`${id}-c`}
						name="custo"
						inputMode="decimal"
						placeholder="0,00"
						className={ENTRADA}
					/>
				</Campo>
			</div>

			<button type="submit" disabled={salvando} className={PRIMARIO}>
				{salvando ? "Registrando…" : "Registrar entrada"}
			</button>
			<Aviso resposta={resposta} />
		</form>
	);
}

/**
 * O ajuste, escondido até ser pedido.
 *
 * Aberto por padrão, cada linha da tabela viraria um formulário — e um campo
 * de quantidade sempre à mão convida a "consertar" o número em vez de
 * registrar o que aconteceu.
 */
export function Ajustar({ lotId }: { lotId: string }) {
	const [resposta, aoAjustar, salvando] = useActionState(registrarAjuste, VAZIO);
	const [aberto, setAberto] = useState(false);

	if (!aberto) {
		return (
			<button
				type="button"
				onClick={() => setAberto(true)}
				className="text-caption-sm text-muted underline"
			>
				Ajustar
			</button>
		);
	}

	return (
		<form action={aoAjustar} className="flex flex-col gap-xs">
			<input type="hidden" name="lotId" value={lotId} />
			<div className="flex gap-xs">
				<input
					name="quantidade"
					aria-label="Quantidade do ajuste"
					inputMode="decimal"
					placeholder="-1"
					className={`${ENTRADA} w-[80px]`}
				/>
				<input
					name="nota"
					aria-label="Motivo do ajuste"
					placeholder="Por quê?"
					className={ENTRADA}
				/>
				<button type="submit" disabled={salvando} className="text-caption-sm text-primary">
					Ok
				</button>
			</div>
			<Aviso resposta={resposta} />
		</form>
	);
}

export function Importar() {
	const [resposta, aoImportar, importando] = useActionState(importarPlanilha, VAZIO);
	const id = useId();

	return (
		<div className="flex flex-col gap-lg">
			<form action={aoImportar} className="flex flex-col gap-md">
				<Campo rotulo="Planilha do fornecedor" htmlFor={id}>
					<input
						id={id}
						name="planilha"
						type="file"
						accept=".csv,text/csv"
						className="text-body-sm"
					/>
				</Campo>
				<p className="m-0 text-caption-sm text-muted">
					Colunas: produto, lote, validade, quantidade, custo_unitario. Data em 31/12/2027 e valor
					com vírgula.
				</p>
				<button type="submit" disabled={importando} className={SECUNDARIO}>
					{importando ? "Importando…" : "Importar"}
				</button>
			</form>

			{/*
			 * A exportação é um link direto, sem formulário e sem confirmação: a
			 * clínica que não consegue tirar os próprios dados está presa, e estar
			 * presa é o motivo pelo qual ela está trocando de sistema agora.
			 */}
			<a href="/estoque/planilha" className="text-caption-sm text-ink underline">
				Baixar o estoque em planilha
			</a>

			<Aviso resposta={resposta} />

			{resposta.problemas && resposta.problemas.length > 0 && (
				<div>
					<p className="m-0 mb-xs text-caption-sm text-muted">
						{resposta.problemas.length}{" "}
						{resposta.problemas.length === 1 ? "linha não entrou" : "linhas não entraram"}:
					</p>
					<ul className="m-0 flex list-none flex-col gap-xs p-0">
						{resposta.problemas.map((p) => (
							<li key={`${p.linha}-${p.coluna}`} className="text-caption-sm text-muted">
								Linha {p.linha}, {p.coluna}: {p.mensagem}
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}

function Campo({
	rotulo,
	htmlFor,
	children,
}: {
	rotulo: string;
	htmlFor: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-col gap-xs">
			<label htmlFor={htmlFor} className="text-caption-sm text-muted">
				{rotulo}
			</label>
			{children}
		</div>
	);
}

function Aviso({ resposta }: { resposta: Resposta }) {
	if (resposta.erro) {
		return (
			<p role="alert" className="m-0 text-caption-sm text-error">
				{resposta.erro}
			</p>
		);
	}
	if (resposta.feito) {
		return (
			<p role="status" className="m-0 text-caption-sm text-muted">
				{resposta.feito}
			</p>
		);
	}
	return null;
}

const PRIMARIO =
	"rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60";
const SECUNDARIO =
	"rounded-md border border-hairline bg-surface-card px-lg py-md text-body-sm text-ink disabled:opacity-60";
const ENTRADA =
	"w-full rounded-sm border border-hairline bg-surface-card px-md py-sm text-body-sm text-ink";
