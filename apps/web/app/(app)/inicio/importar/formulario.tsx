"use client";

import {
	arquivosNecessarios,
	arrastadosPor,
	type EscopoDaImportacao,
	fecharEscopo,
	OBJETOS_IMPORTAVEIS,
	ROTULO_DO_OBJETO,
	totalDe,
} from "@pelevia/core/browser";
import { useActionState, useState } from "react";
import { type EstadoDaImportacao, importarDoBelle } from "./actions";

const EXPLICACAO: Record<string, string> = {
	clientes: "Nome, telefone e CPF de quem já é cliente lá.",
	profissionais: "Quem atende. Sai da coluna do relatório de atendimentos.",
	servicos: "O que a clínica faz, já classificado por privacidade.",
	atendimentos: "O histórico de visitas. É o que alimenta o motor.",
	vendas: "O que foi vendido e o que virou receita.",
};

/**
 * A tela de trazer o Belle.
 *
 * Duas coisas que ela faz e que não são óbvias:
 *
 * **Marca sozinha o que faltou.** Atendimento sem cliente, profissional e
 * serviço é linha órfã. Em vez de recusar a combinação — e obrigar a clínica a
 * descobrir a regra tentando —, o que falta acende junto, com a razão escrita.
 *
 * **Pede só o arquivo que o escopo usa.** Marcar "só serviços" ainda pede o
 * relatório de atendimentos, porque é de lá que serviço sai; e a tela diz isso
 * em vez de deixar a clínica adivinhar.
 */
export function FormularioDeImportacao() {
	const [estado, acao, rodando] = useActionState<EstadoDaImportacao, FormData>(importarDoBelle, {});
	const [pedido, setPedido] = useState<Partial<EscopoDaImportacao>>({
		clientes: true,
		atendimentos: true,
		vendas: true,
	});

	const escopo = fecharEscopo(pedido);
	const arrastados = new Set(arrastadosPor(pedido));
	const precisa = arquivosNecessarios(escopo);
	const nada = OBJETOS_IMPORTAVEIS.every((o) => !escopo[o]);

	return (
		<form action={acao} className="flex flex-col gap-lg mt-lg max-w-[620px]">
			<fieldset className="border-0 p-0 m-0 flex flex-col gap-sm">
				<legend className="text-title font-medium text-ink mb-sm">O que trazer</legend>

				{OBJETOS_IMPORTAVEIS.map((o) => {
					const porDependencia = arrastados.has(o);
					return (
						<label key={o} className="flex items-start gap-sm cursor-pointer">
							<input
								type="checkbox"
								name={o}
								checked={escopo[o]}
								onChange={(e) => setPedido((p) => ({ ...p, [o]: e.target.checked }))}
								className="mt-xxs"
							/>
							<span className="text-body-sm text-ink">
								{ROTULO_DO_OBJETO[o]}
								{porDependencia ? (
									<span className="text-micro text-muted ml-xs">
										ligado porque o que você marcou depende disto
									</span>
								) : null}
								<span className="block text-micro text-muted mt-xxs">{EXPLICACAO[o]}</span>
							</span>
						</label>
					);
				})}
			</fieldset>

			<fieldset className="border-0 p-0 m-0 flex flex-col gap-md">
				<legend className="text-title font-medium text-ink mb-xs">De onde</legend>
				<p className="text-caption-sm text-muted m-0">
					No Belle: abra o relatório, aplique o período, e use{" "}
					<strong className="font-medium text-ink-body">Exportar → Gerar Excel</strong>.
				</p>

				{precisa.atendimentos ? (
					<label className="flex flex-col gap-xs">
						<span className="text-caption-sm text-ink font-medium">
							Relatório de Atendimentos
							<span className="text-micro text-muted font-normal ml-xs">Operacional</span>
						</span>
						<input
							type="file"
							name="atendimentosXlsx"
							accept=".xlsx,.xls"
							className="text-body-sm file:mr-md file:h-row-compact file:px-base
							           file:rounded-sm file:border file:border-hairline file:bg-canvas
							           file:text-body-sm file:text-ink hover:file:border-border-strong"
						/>
					</label>
				) : null}

				{precisa.vendas ? (
					<label className="flex flex-col gap-xs">
						<span className="text-caption-sm text-ink font-medium">
							Demonstrativo de Vendas — Detalhado
							<span className="text-micro text-muted font-normal ml-xs">Financeiro</span>
						</span>
						<input
							type="file"
							name="vendasXlsx"
							accept=".xlsx,.xls"
							className="text-body-sm file:mr-md file:h-row-compact file:px-base
							           file:rounded-sm file:border file:border-hairline file:bg-canvas
							           file:text-body-sm file:text-ink hover:file:border-border-strong"
						/>
					</label>
				) : null}
			</fieldset>

			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={rodando || nada}
					className="h-row-roomy px-xl rounded-sm bg-primary text-on-primary text-body-sm font-medium
					           hover:bg-primary-active disabled:bg-primary-disabled transition-colors"
				>
					{rodando ? "Trazendo…" : "Trazer agora"}
				</button>
				{rodando ? (
					<span className="text-caption-sm text-muted">
						Não feche a aba. Uma clínica de cinco mil pessoas leva alguns minutos.
					</span>
				) : null}
			</div>

			{estado.erro ? (
				<p className="text-body-sm text-error m-0 border border-hairline rounded-sm p-base">
					{estado.erro}
				</p>
			) : null}

			{estado.resultado ? <Placar estado={estado} /> : null}
		</form>
	);
}

/**
 * O placar.
 *
 * Sempre com o número, nunca só "importado com sucesso": a clínica precisa
 * comparar com o que ela vê no Belle, e é assim que uma planilha cortada pela
 * metade é descoberta no mesmo dia em vez de em três meses.
 */
function Placar({ estado }: { estado: EstadoDaImportacao }) {
	const r = estado.resultado;
	if (!r) return null;

	const linhas = OBJETOS_IMPORTAVEIS.filter((o) => totalDe(r[o]) > 0 || r[o].ignorados > 0);
	const c = r.clientes;

	return (
		<div className="border border-hairline rounded-md p-lg flex flex-col gap-md">
			<h3 className="text-title font-medium text-ink m-0">Pronto</h3>

			<table className="w-full border-collapse">
				<thead>
					<tr className="border-b border-hairline">
						<th className="text-left text-micro text-muted font-medium py-xs">Objeto</th>
						<th className="text-right text-micro text-muted font-medium py-xs">Novos</th>
						<th className="text-right text-micro text-muted font-medium py-xs">Atualizados</th>
						<th className="text-right text-micro text-muted font-medium py-xs">Fora</th>
					</tr>
				</thead>
				<tbody>
					{linhas.map((o) => (
						<tr key={o} className="border-b border-hairline-soft">
							<td className="h-row-compact text-body-sm text-ink">{ROTULO_DO_OBJETO[o]}</td>
							<td className="h-row-compact text-body-sm text-ink-body text-right tabular-nums">
								{r[o].criados}
							</td>
							<td className="h-row-compact text-body-sm text-ink-body text-right tabular-nums">
								{r[o].atualizados}
							</td>
							<td className="h-row-compact text-body-sm text-muted text-right tabular-nums">
								{r[o].ignorados || "—"}
							</td>
						</tr>
					))}
					{linhas.length === 0 ? (
						<tr>
							<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
								As planilhas não tinham nada dentro do que você marcou.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>

			{/*
			  Adoção e CPF repetido são notícia só de cliente — nenhum outro objeto
			  tem documento único. Ficam fora da tabela e só aparecem quando
			  aconteceram, em vez de duas colunas de travessão nas outras quatro
			  linhas.
			*/}
			{c.adotados > 0 ? (
				<p className="text-micro text-muted m-0">
					<strong className="font-medium text-ink-body">{c.adotados}</strong>{" "}
					{c.adotados === 1 ? "ficha já existia" : "fichas já existiam"} aqui e passaram a apontar
					para o Belle — casadas por CPF igual. É o único número em que encostamos numa ficha que
					não fomos nós que criamos; se estiver alto demais, vale conferir.
				</p>
			) : null}
			{c.cpfRepetido > 0 ? (
				<p className="text-micro text-muted m-0">
					<strong className="font-medium text-ink-body">{c.cpfRepetido}</strong>{" "}
					{c.cpfRepetido === 1 ? "ficha entrou" : "fichas entraram"} sem o CPF, porque outra ficha
					do Belle já usa aquele documento — cadastro duplicado lá, que vale a pena arrumar.
				</p>
			) : null}
			<p className="text-micro text-muted m-0">
				<strong className="font-medium text-ink-body">Fora</strong> são linhas sem identificador do
				Belle, ou apontando para alguém que não veio nesta rodada.
			</p>
			<p className="text-micro text-muted m-0">
				Pode rodar de novo quando quiser: quem já veio é atualizado, não duplicado.
			</p>
		</div>
	);
}
