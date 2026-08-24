"use client";

import { TIPOS_DE_CAMPO_DA_CLIENTE } from "@pelevia/core/browser";
import { useActionState, useState } from "react";
import { type EstadoDaTroca, trocarTipoDoCampo } from "../actions";

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";

const ROTULO_DO_TIPO: Record<string, string> = {
	texto: "Texto curto",
	numero: "Número",
	data: "Data",
	escolha: "Escolha entre opções",
};

/**
 * Trocar o tipo de um campo.
 *
 * É migração de dado com cara de formulário, e a tela existe para não deixar
 * isso escondido. "Texto" para "Número" converte `3` e não converte `três`; a
 * clínica precisa ver de quem é a ficha que vai perder valor **antes** de
 * decidir, porque muitas vezes a decisão certa é corrigir três fichas à mão e
 * só então trocar.
 *
 * Dois estágios no mesmo formulário. O primeiro envio devolve a prévia e não
 * escreve nada; o segundo, com a caixinha marcada, executa. Quando não há
 * perda, o primeiro envio já executa — um diálogo que sempre aparece é um
 * diálogo que ninguém lê.
 *
 * O `nonce` existe porque `useActionState` não tem como ser zerado: trocar de
 * ideia sobre o tipo depois de ver a prévia precisa jogar a prévia fora, e a
 * única forma honesta é remontar o formulário.
 */
export function TrocaDeTipo({
	aoFechar,
	...props
}: {
	id: string;
	tipoAtual: string;
	rotulo: string;
	aoFechar: () => void;
}) {
	const [nonce, setNonce] = useState(0);
	return (
		<Formulario
			key={nonce}
			{...props}
			aoFechar={aoFechar}
			aoReiniciar={() => setNonce((n) => n + 1)}
		/>
	);
}

function Formulario({
	id,
	tipoAtual,
	rotulo,
	aoFechar,
	aoReiniciar,
}: {
	id: string;
	tipoAtual: string;
	rotulo: string;
	aoFechar: () => void;
	aoReiniciar: () => void;
}) {
	const [estado, acao, pendente] = useActionState<EstadoDaTroca, FormData>(trocarTipoDoCampo, {});
	const [tipo, setTipo] = useState(tipoAtual);
	const [opcoes, setOpcoes] = useState("");

	const previa = estado.previa;

	/**
	 * Com a prévia na tela, o tipo para de ser editável.
	 *
	 * Não é enfeite: a prévia foi calculada **para um destino**, e deixar o
	 * seletor ativo permitiria confirmar uma perda que foi medida para outro
	 * tipo. Quem quer outro destino reinicia e vê a prévia daquele.
	 */
	const decidido = previa !== undefined;

	return (
		<form
			action={acao}
			className="border border-hairline rounded-md p-base flex flex-col gap-md max-w-[520px]"
		>
			<input type="hidden" name="id" value={id} />

			<div className="flex items-baseline gap-sm">
				<h3 className="text-caption-sm text-ink font-medium m-0">Trocar o tipo de {rotulo}</h3>
				<button
					type="button"
					onClick={aoFechar}
					className="text-micro text-muted hover:text-ink ml-auto transition-colors"
				>
					Fechar
				</button>
			</div>

			{decidido ? (
				<>
					{/*
					  O tipo vai por campo escondido, e não pelo seletor. Um seletor
					  desabilitado não é enviado pelo navegador, e o que chegaria ao
					  servidor no segundo envio seria vazio.
					*/}
					<input type="hidden" name="tipo" value={tipo} />
					<input type="hidden" name="opcoes" value={opcoes} />
					<p className="text-caption-sm text-ink-body m-0">
						{ROTULO_DO_TIPO[tipoAtual]} →{" "}
						<strong className="font-medium">{ROTULO_DO_TIPO[tipo]}</strong>
						<button
							type="button"
							onClick={aoReiniciar}
							className="text-micro text-muted hover:text-ink ml-md transition-colors"
						>
							escolher outro
						</button>
					</p>
				</>
			) : (
				<>
					<label className="flex flex-col gap-xs">
						<span className="text-micro text-muted">
							Hoje é {ROTULO_DO_TIPO[tipoAtual]?.toLowerCase()}. Passa a ser:
						</span>
						<select
							name="tipo"
							value={tipo}
							onChange={(e) => setTipo(e.target.value)}
							className={CAMPO}
						>
							{TIPOS_DE_CAMPO_DA_CLIENTE.map((t) => (
								<option key={t} value={t}>
									{ROTULO_DO_TIPO[t]}
								</option>
							))}
						</select>
					</label>

					{tipo === "escolha" ? (
						<label className="flex flex-col gap-xs">
							<span className="text-micro text-muted">Opções do novo tipo, uma por linha</span>
							<textarea
								name="opcoes"
								rows={4}
								value={opcoes}
								onChange={(e) => setOpcoes(e.target.value)}
								className="px-base py-sm border border-hairline rounded-sm text-body-sm
								           hover:border-border-strong focus:border-ink outline-none resize-y"
							/>
						</label>
					) : null}
				</>
			)}

			{/*
			  A prévia é o produto desta tela. Sem ela a clínica troca o tipo e
			  descobre semanas depois que doze fichas ficaram em branco.
			*/}
			{previa ? (
				<div className="border border-hairline-soft rounded-sm p-base flex flex-col gap-sm">
					<p className="text-caption-sm text-ink m-0">
						{previa.total} {previa.total === 1 ? "ficha tem" : "fichas têm"} este campo preenchido.{" "}
						{previa.convertidos.length} {previa.convertidos.length === 1 ? "vira" : "viram"} o
						formato novo.
					</p>
					<p className="text-caption-sm text-error m-0">
						{previa.perdas.length} {previa.perdas.length === 1 ? "perde" : "perdem"} o valor:
					</p>
					<ul className="list-none p-0 m-0 flex flex-col gap-xxs max-h-[200px] overflow-y-auto">
						{previa.perdas.map((p) => (
							<li key={p.clientId} className="text-micro text-ink-body">
								{p.nomeDaCliente} — <span className="text-muted">{p.valorAtual}</span>
							</li>
						))}
					</ul>
					<label className="flex items-start gap-sm mt-xs">
						<input name="confirmado" type="checkbox" required className="mt-xxs" />
						<span className="text-caption-sm text-ink-body">
							Entendi que esses {previa.perdas.length}{" "}
							{previa.perdas.length === 1 ? "valor será apagado" : "valores serão apagados"}.
						</span>
					</label>
				</div>
			) : null}

			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={pendente}
					className="h-row-compact px-lg rounded-sm border border-hairline text-body-sm text-ink
					           hover:border-border-strong disabled:text-muted transition-colors"
				>
					{pendente ? "Conferindo…" : previa ? "Trocar mesmo assim" : "Ver o que muda"}
				</button>
				{estado.erro ? <span className="text-micro text-error">{estado.erro}</span> : null}
				{estado.ok && estado.aplicada ? (
					<span className="text-micro text-ink-body">
						Trocado. {estado.aplicada.convertidos.length} convertido
						{estado.aplicada.convertidos.length === 1 ? "" : "s"}
						{estado.aplicada.perdas.length > 0
							? `, ${estado.aplicada.perdas.length} apagado${
									estado.aplicada.perdas.length === 1 ? "" : "s"
								}`
							: ""}
						.
					</span>
				) : null}
			</div>
		</form>
	);
}
