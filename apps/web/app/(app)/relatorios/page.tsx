import { comClinica } from "@pelevia/app-kit";
import {
	dia as diaDe,
	instanteLocal,
	linhaDeServico,
	liquidoDoPeriodo,
	narrarMes,
	participacao,
	sessoesRealizadas,
	ticketDoPeriodo,
} from "@pelevia/core";
import {
	consumoDeServicos,
	fatosDoMes,
	rankingDeProfissionais,
	receitaDoPeriodo,
	receitaPorServico,
} from "@pelevia/tenancy";
import { Periodo } from "./periodo";

export const metadata = { title: "Relatórios · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * Os relatórios.
 *
 * Tabela compacta, e **toda célula de número mostra a conta abaixo**. É a regra
 * do produto, e ela não é enfeite: um relatório que só dá o resultado obriga a
 * clínica a confiar sem entender, e quem não entende ou ignora o número ou o
 * usa errado numa reunião.
 *
 * Compacto significa `h-row-compact` e uma linha de conta em `text-micro`, não
 * fonte menor no número: o número continua legível de longe; a conta é para
 * quem chega perto.
 */

function janela(de: string, ate: string): { inicio: Date; fim: Date } {
	return { inicio: instanteLocal(de, "00:00"), fim: instanteLocal(somarUmDia(ate), "00:00") };
}

function somarUmDia(iso: string): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}

function trintaDiasAtras(): string {
	const d = new Date();
	d.setUTCDate(d.getUTCDate() - 29);
	return d.toISOString().slice(0, 10);
}

const CABECALHO = "text-left text-micro text-muted font-medium py-sm";
const NUMERO = "text-right text-micro text-muted font-medium py-sm";

export default async function Relatorios({
	searchParams,
}: {
	searchParams: Promise<{ de?: string; ate?: string }>;
}) {
	const { de: deParam, ate: ateParam } = await searchParams;
	const iso = /^\d{4}-\d{2}-\d{2}$/;
	const de = iso.test(deParam ?? "") ? (deParam as string) : trintaDiasAtras();
	const ate = iso.test(ateParam ?? "") ? (ateParam as string) : diaDe(new Date());
	const { inicio, fim } = janela(de, ate);

	/** O mês fechado mais recente dentro do recorte. A narrativa é sempre mensal. */
	const mes = ate.slice(0, 7);

	const { receita, servicos, consumo, profissionais, fatos } = await comClinica(
		"finance.read",
		async (tx) => ({
			receita: await receitaDoPeriodo(tx, inicio, fim),
			servicos: await receitaPorServico(tx, inicio, fim),
			consumo: await consumoDeServicos(tx, inicio, fim),
			profissionais: await rankingDeProfissionais(tx, inicio, fim),
			fatos: await fatosDoMes(tx, mes),
		}),
	);

	const narrativa = narrarMes(fatos);

	const liquido = liquidoDoPeriodo(receita);
	const ticket = ticketDoPeriodo(receita);

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Relatórios</h1>
			<Periodo de={de} ate={ate} />

			<section className="mt-lg flex flex-wrap gap-section">
				<Destaque rotulo="Receita" n={liquido} />
				<Destaque rotulo="Ticket médio" n={ticket} />
				<Destaque
					rotulo="Vendas"
					n={{
						texto: String(receita.vendas),
						conta: `no período de ${de.split("-").reverse().join("/")} a ${ate
							.split("-")
							.reverse()
							.join("/")}`,
					}}
				/>
			</section>

			{/*
			  A narrativa vem antes das tabelas. Quem abre o relatório quer saber
			  o que aconteceu; a tabela é para quem já sabe e quer conferir.
			*/}
			<section className="mt-section max-w-[62ch]">
				<h2 className="text-display-sm font-medium text-ink mb-md">{narrativa.titulo}</h2>
				{narrativa.frases.map((f) => (
					<p key={f.texto} className="text-body text-ink-body m-0 mt-sm">
						{f.texto}
						{f.estimativa ? (
							<span className="text-micro text-muted ml-xs align-middle">estimativa</span>
						) : null}
					</p>
				))}
			</section>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Vendas por serviço</h2>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className={CABECALHO}>Serviço</th>
						<th className={NUMERO}>Receita</th>
						<th className={NUMERO}>Participação</th>
					</tr>
				</thead>
				<tbody>
					{servicos.map((s) => {
						const linha = linhaDeServico(s);
						const parte = participacao(s.liquidoCents, receita.liquidoCents);
						return (
							<tr key={s.descricao} className="border-b border-hairline-soft align-top">
								<td className="h-row-compact text-body-sm text-ink">{s.descricao}</td>
								<td className="py-sm text-right">
									<span className="block text-body-sm text-ink tabular-nums">{linha.texto}</span>
									<span className="block text-micro text-muted tabular-nums">{linha.conta}</span>
								</td>
								<td className="py-sm text-right">
									<span className="block text-body-sm text-ink tabular-nums">{parte.texto}</span>
									<span className="block text-micro text-muted tabular-nums">{parte.conta}</span>
								</td>
							</tr>
						);
					})}
					<Vazia n={servicos.length} colunas={3} />
				</tbody>
			</table>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Consumo de serviços</h2>
			<p className="text-body-sm text-ink-body max-w-[62ch] mb-md">
				Sessões realizadas e sessões vendidas são números diferentes: um pacote de dez vendido em
				janeiro é uma venda em janeiro e dez sessões espalhadas pelo semestre.
			</p>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className={CABECALHO}>Serviço</th>
						<th className={NUMERO}>Realizadas</th>
						<th className={NUMERO}>Vendidas</th>
					</tr>
				</thead>
				<tbody>
					{consumo.map((c) => {
						const n = sessoesRealizadas(c);
						return (
							<tr key={c.descricao} className="border-b border-hairline-soft align-top">
								<td className="h-row-compact text-body-sm text-ink">{c.descricao}</td>
								<td className="py-sm text-right">
									<span className="block text-body-sm text-ink tabular-nums">{n.texto}</span>
									<span className="block text-micro text-muted">{n.conta}</span>
								</td>
								<td className="h-row-compact text-right text-body-sm text-ink-body tabular-nums">
									{c.vendidas}
								</td>
							</tr>
						);
					})}
					<Vazia n={consumo.length} colunas={3} />
				</tbody>
			</table>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Por profissional</h2>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className={CABECALHO}>Profissional</th>
						<th className={NUMERO}>Receita</th>
						<th className={NUMERO}>Atendimentos</th>
					</tr>
				</thead>
				<tbody>
					{profissionais.map((p) => {
						const parte = participacao(p.liquidoCents, receita.liquidoCents);
						const porVenda = ticketDoPeriodo({
							liquidoCents: p.liquidoCents,
							vendas: p.vendas,
						});
						return (
							<tr key={p.id} className="border-b border-hairline-soft align-top">
								<td className="h-row-compact text-body-sm text-ink">{p.nome}</td>
								<td className="py-sm text-right">
									<span className="block text-body-sm text-ink tabular-nums">
										{parte.conta.split(" de ")[0]}
									</span>
									{/*
									  Duas contas na mesma célula: quanto do total ela fez, e
									  quanto rende cada venda dela. As duas respondem perguntas
									  diferentes sobre a mesma pessoa.
									*/}
									<span className="block text-micro text-muted tabular-nums">
										{parte.texto} do total · {porVenda.texto} por venda
									</span>
								</td>
								<td className="h-row-compact text-right text-body-sm text-ink-body tabular-nums">
									{p.atendimentos}
								</td>
							</tr>
						);
					})}
					<Vazia n={profissionais.length} colunas={3} />
				</tbody>
			</table>
		</>
	);
}

function Destaque({ rotulo, n }: { rotulo: string; n: { texto: string; conta: string } }) {
	return (
		<div>
			<span className="block text-micro text-muted font-medium">{rotulo}</span>
			<span className="block text-display-md font-medium text-ink tabular-nums tracking-[-0.2px]">
				{n.texto}
			</span>
			<span className="block text-caption-sm text-ink-body mt-xxs">{n.conta}</span>
		</div>
	);
}

function Vazia({ n, colunas }: { n: number; colunas: number }) {
	if (n > 0) return null;
	return (
		<tr>
			<td colSpan={colunas} className="h-row-roomy text-body-sm text-muted">
				Nada no período.
			</td>
		</tr>
	);
}
