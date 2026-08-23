import { comClinica } from "@pelevia/app-kit";
import { CAPABILITIES, emReais, isCapability } from "@pelevia/core";
import { type ExecucaoNoLog, lerCustoPorMes, lerExecucoes } from "@pelevia/tenancy";

export const metadata = { title: "Execuções · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O log de execução dos agentes.
 *
 * É a tela que responde "por que o agente não falou com a Maria?" sem
 * precisar de nós. Cada execução mostra o que o agente tentou, o que foi
 * **recusado**, e quanto custou.
 */

const ESTADO: Record<string, string> = {
	ok: "Concluída",
	budget_exceeded: "Parou no limite de tokens",
	error: "Falhou",
	blocked: "Bloqueada pelo guarda-corpo",
	running: "Rodando",
};

export default async function Execucoes() {
	const { execucoes, custos } = await comClinica("agents.read", async (tx) => ({
		execucoes: await lerExecucoes(tx),
		custos: await lerCustoPorMes(tx),
	}));

	return (
		<>
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Execuções</h1>

			<section className="mt-lg max-w-[860px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Custo</h2>
				{custos.length === 0 ? (
					<p className="text-body-sm text-muted">Nenhuma execução ainda.</p>
				) : (
					<ul className="m-0 flex list-none flex-wrap gap-md p-0">
						{custos.map((c) => (
							<li
								key={c.mes}
								className="min-w-[160px] rounded-md border border-hairline px-lg py-md"
							>
								<p className="m-0 text-display-sm font-medium tabular-nums">
									{/* Millicents são milésimos de centavo. */}
									{emReais(Math.round(c.custoMillicents / 1000))}
								</p>
								<p className="m-0 text-caption-sm text-muted">
									{c.mes} · {c.execucoes} {c.execucoes === 1 ? "execução" : "execuções"}
								</p>
							</li>
						))}
					</ul>
				)}
			</section>

			<section className="mt-section max-w-[860px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Últimas execuções</h2>
				{execucoes.length === 0 ? (
					<p className="text-body-sm text-muted">Nada rodou ainda.</p>
				) : (
					<ul className="m-0 flex list-none flex-col gap-sm p-0">
						{execucoes.map((e) => (
							<Execucao key={e.id} execucao={e} />
						))}
					</ul>
				)}
			</section>
		</>
	);
}

function Execucao({ execucao }: { execucao: ExecucaoNoLog }) {
	const recusadas = execucao.chamadas.filter((c) => c.recusada);

	return (
		<li
			className={`rounded-md border bg-surface-card px-lg py-md ${
				recusadas.length > 0 || execucao.erro ? "border-error" : "border-hairline"
			}`}
		>
			<div className="flex items-baseline justify-between gap-md">
				<span className="text-body-sm font-medium text-ink">{execucao.agente}</span>
				<span className="text-caption-sm text-muted">
					{execucao.iniciadaEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
				</span>
			</div>

			<p className="mt-xs mb-md text-caption-sm text-muted">
				{ESTADO[execucao.estado] ?? execucao.estado} ·{" "}
				{execucao.tokensEntrada + execucao.tokensSaida} tokens ·{" "}
				{emReais(Math.round(execucao.custoMillicents / 1000))}
			</p>

			{execucao.erro && <p className="mb-md text-caption-sm text-error">{execucao.erro}</p>}

			{execucao.chamadas.length > 0 && (
				<ul className="m-0 flex list-none flex-col gap-xs p-0">
					{execucao.chamadas.map((c, i) => (
						<li
							// biome-ignore lint/suspicious/noArrayIndexKey: log de execução encerrada, que nunca reordena nem cresce
							key={`${c.capacidade}-${i}`}
							className={`text-caption-sm ${c.recusada ? "text-error" : "text-muted"}`}
						>
							{/*
							 * A chamada recusada aparece, com a capacidade que ela tentou
							 * alcançar. É aqui que um prompt brigando com um trilho fica
							 * visível — sem esta linha, a briga acontece em silêncio.
							 */}
							{c.recusada ? "Recusado" : "Usou"}:{" "}
							{isCapability(c.capacidade) ? CAPABILITIES[c.capacidade].descricao : c.capacidade}
							{c.motivo && ` — ${c.motivo}`}
						</li>
					))}
				</ul>
			)}
		</li>
	);
}
