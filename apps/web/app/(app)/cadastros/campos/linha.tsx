"use client";

import { useState } from "react";
import { arquivarCampo, reativarCampo } from "../actions";
import { TrocaDeTipo } from "./troca-de-tipo";

const TIPO: Record<string, string> = {
	texto: "Texto",
	numero: "Número",
	data: "Data",
	escolha: "Escolha",
};

export interface CampoNaLista {
	id: string;
	rotulo: string;
	tipo: string;
	opcoes: readonly string[];
	obrigatorio: boolean;
	clinico: boolean;
	visivelParaAgente: boolean;
	arquivado: boolean;
}

/**
 * Uma linha da lista de campos.
 *
 * Componente de cliente por um motivo só: a troca de tipo abre um painel que
 * precisa da largura da tabela inteira, e isso é uma segunda `<tr>` que aparece
 * e some. Espremer o painel dentro da célula de ações foi a primeira tentativa
 * e ficou ilegível — o formulário passava por cima das linhas vizinhas.
 */
export function LinhaDeCampo({ campo }: { campo: CampoNaLista }) {
	const [trocando, setTrocando] = useState(false);

	return (
		<>
			<tr className="border-b border-hairline-soft hover:bg-surface-soft">
				<td className="h-row-default text-body-sm text-ink">
					{campo.rotulo}
					{campo.obrigatorio ? (
						<span className="text-micro text-muted ml-xs">obrigatório</span>
					) : null}
					{campo.tipo === "escolha" ? (
						<span className="block text-micro text-muted truncate max-w-[280px]">
							{campo.opcoes.join(" · ")}
						</span>
					) : null}
				</td>
				<td className="h-row-default text-body-sm text-ink-body">{TIPO[campo.tipo]}</td>
				<td className="h-row-default text-caption-sm text-ink-body">
					{campo.clinico ? "só quem lê prontuário" : "toda a equipe"}
					<span className="block text-micro text-muted">
						{campo.visivelParaAgente ? "agentes leem" : "agentes não leem"}
					</span>
				</td>
				<td className="h-row-default text-caption-sm">
					{campo.arquivado ? (
						<span className="text-muted-soft">arquivado</span>
					) : (
						<span className="text-ink-body">em uso</span>
					)}
				</td>
				<td className="h-row-default text-caption-sm text-right">
					{campo.arquivado ? (
						<form action={reativarCampo} className="inline">
							<input type="hidden" name="id" value={campo.id} />
							<button type="submit" className="text-muted hover:text-ink transition-colors">
								Reativar
							</button>
						</form>
					) : (
						<span className="flex gap-md justify-end">
							<a
								href={`/cadastros/campos?editar=${campo.id}`}
								className="text-muted hover:text-ink transition-colors"
							>
								Editar
							</a>
							<form action={arquivarCampo} className="inline">
								<input type="hidden" name="id" value={campo.id} />
								<button type="submit" className="text-muted hover:text-ink transition-colors">
									Arquivar
								</button>
							</form>
							<button
								type="button"
								onClick={() => setTrocando((t) => !t)}
								className="text-muted hover:text-ink transition-colors"
							>
								Trocar tipo
							</button>
						</span>
					)}
				</td>
			</tr>

			{trocando ? (
				<tr>
					<td colSpan={5} className="pb-md">
						<TrocaDeTipo
							id={campo.id}
							tipoAtual={campo.tipo}
							rotulo={campo.rotulo}
							aoFechar={() => setTrocando(false)}
						/>
					</td>
				</tr>
			) : null}
		</>
	);
}
