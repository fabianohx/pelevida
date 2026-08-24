"use client";

import type { DefinicaoDeCampo, ValorDeCampo } from "@pelevia/core/browser";
import { textoDoValor } from "@pelevia/core/browser";
import { useActionState } from "react";
import { type EstadoDosCampos, salvarCampos } from "./actions";

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";

/**
 * Os campos personalizados na ficha.
 *
 * Um formulário só, e não um "editar" por campo: quem preenche isto é a
 * recepção com a cliente na frente, e seis salvamentos seguidos são seis
 * chances de perder metade do que foi digitado.
 *
 * Os arquivados aparecem, em bloco separado e sem input. O valor está no banco
 * e continua valendo; escondê-lo faria a ficha mentir por omissão. Sem input
 * porque o servidor recusaria de qualquer forma — e um campo que aceita
 * digitação e não salva é pior que um campo que não aceita.
 */
export function CamposDaCliente({
	clienteId,
	definicoes,
	valores,
	podeEditar,
}: {
	clienteId: string;
	definicoes: DefinicaoDeCampo[];
	valores: Record<string, ValorDeCampo>;
	podeEditar: boolean;
}) {
	const [estado, acao, pendente] = useActionState<EstadoDosCampos, FormData>(salvarCampos, {});

	const ativos = definicoes.filter((d) => !d.arquivadoEm);
	const arquivados = definicoes.filter((d) => d.arquivadoEm && valores[d.id] !== undefined);

	if (ativos.length === 0 && arquivados.length === 0) {
		return (
			<p className="text-caption-sm text-muted mt-xl max-w-[62ch]">
				Nenhum campo personalizado ainda.{" "}
				<a href="/cadastros/campos" className="text-ink hover:text-primary transition-colors">
					Criar em Cadastros
				</a>{" "}
				— tipo de pele, como conheceu a clínica, quem indicou.
			</p>
		);
	}

	return (
		<section className="mt-xl max-w-[520px]">
			<h2 className="text-title font-medium text-ink m-0">Mais sobre a cliente</h2>

			{ativos.length > 0 ? (
				<form action={acao} className="mt-md flex flex-col gap-md">
					<input type="hidden" name="clienteId" value={clienteId} />

					{ativos.map((d) => (
						<div key={d.id} className="grid grid-cols-[160px_minmax(0,1fr)] gap-md items-center">
							<label htmlFor={`campo-${d.id}`} className="text-caption-sm text-muted">
								{d.rotulo}
								{d.obrigatorio ? <span className="text-error ml-xxs">*</span> : null}
							</label>
							<span className="flex flex-col gap-xxs">
								<Entrada campo={d} valor={valores[d.id]} desabilitado={!podeEditar} />
								{estado.rejeicoes?.[d.id] ? (
									<span className="text-micro text-error">{estado.rejeicoes[d.id]}</span>
								) : null}
							</span>
						</div>
					))}

					{podeEditar ? (
						<div className="flex items-center gap-md mt-xs">
							<button
								type="submit"
								disabled={pendente}
								className="h-row-compact px-lg rounded-sm bg-primary text-on-primary text-body-sm
								           font-medium hover:bg-primary-active disabled:bg-primary-disabled
								           transition-colors"
							>
								{pendente ? "Salvando…" : "Salvar"}
							</button>
							{estado.ok ? <span className="text-micro text-ink-body">Salvo.</span> : null}
							{estado.erro ? <span className="text-micro text-error">{estado.erro}</span> : null}
						</div>
					) : null}
				</form>
			) : null}

			{arquivados.length > 0 ? (
				<div className="mt-lg pt-md border-t border-hairline-soft">
					<p className="text-micro text-muted">
						Campos arquivados. O que já estava preenchido continua aqui.
					</p>
					<dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-sm mt-sm m-0">
						{arquivados.map((d) => (
							<div key={d.id} className="contents">
								<dt className="text-caption-sm text-muted-soft">{d.rotulo}</dt>
								<dd className="text-body-sm text-muted m-0">{textoDoValor(d, valores[d.id])}</dd>
							</div>
						))}
					</dl>
				</div>
			) : null}
		</section>
	);
}

function Entrada({
	campo,
	valor,
	desabilitado,
}: {
	campo: DefinicaoDeCampo;
	valor: ValorDeCampo | undefined;
	desabilitado: boolean;
}) {
	const comum = {
		id: `campo-${campo.id}`,
		name: campo.id,
		disabled: desabilitado,
		className: CAMPO,
	};

	if (campo.tipo === "escolha") {
		return (
			<select {...comum} defaultValue={valor === undefined ? "" : String(valor)}>
				<option value="">—</option>
				{/*
				  Uma opção que a clínica removeu depois continua listada quando esta
				  cliente a tem: sem isso o `select` cairia no travessão e salvar
				  apagaria uma resposta que ninguém quis apagar.
				*/}
				{opcoesVisiveis(campo, valor).map((o) => (
					<option key={o} value={o}>
						{o}
					</option>
				))}
			</select>
		);
	}

	return (
		<input
			{...comum}
			type={campo.tipo === "numero" ? "number" : campo.tipo === "data" ? "date" : "text"}
			step={campo.tipo === "numero" ? "any" : undefined}
			defaultValue={valor === undefined ? "" : String(valor)}
		/>
	);
}

function opcoesVisiveis(campo: DefinicaoDeCampo, valor: ValorDeCampo | undefined): string[] {
	const atual = valor === undefined ? null : String(valor);
	return atual !== null && !campo.opcoes.includes(atual)
		? [...campo.opcoes, atual]
		: [...campo.opcoes];
}
