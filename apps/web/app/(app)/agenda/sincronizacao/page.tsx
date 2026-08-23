import { comClinica } from "@pelevia/app-kit";
import { REGRA_DE_CONFLITO } from "@pelevia/core";
import { lerVinculos } from "@pelevia/tenancy";
import Link from "next/link";

export const metadata = { title: "Sincronização · Pelevia" };

const ESTADO: Record<string, { rotulo: string; classe: string }> = {
	connected: { rotulo: "Sincronizando", classe: "text-ink-body" },
	expired: { rotulo: "Expirou", classe: "text-error" },
	revoked: { rotulo: "Desconectado", classe: "text-error" },
	error: { rotulo: "Tentando de novo", classe: "text-muted" },
};

const QUANDO = new Intl.DateTimeFormat("pt-BR", {
	dateStyle: "short",
	timeStyle: "short",
	timeZone: "America/Sao_Paulo",
});

export default async function Sincronizacao() {
	const vinculos = await comClinica("agenda.read", (tx) => lerVinculos(tx));

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">
					Sincronização com o Google
				</h1>
				<Link
					href="/agenda"
					className="ml-auto h-xl px-md inline-flex items-center rounded-full border
					           border-hairline text-caption-sm text-ink-body hover:border-border-strong"
				>
					Voltar à agenda
				</Link>
			</div>

			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Duas vias, com o Pelevia mandando. <b className="text-ink">Atendimento sai</b> como evento
				no calendário do profissional; <b className="text-ink">bloqueio entra</b> como horário
				ocupado. Um evento do Google nunca vira cliente nem atendimento.
			</p>

			{/* A regra de conflito na tela, e não só no código: regra que o usuário
			    descobre sendo surpreendido por ela não é regra, é armadilha. */}
			<p className="text-caption-sm text-ink-body mt-base max-w-[62ch] border-l-2 border-hairline pl-base">
				{REGRA_DE_CONFLITO}
			</p>

			<table className="w-full border-collapse mt-lg max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className={TH}>Profissional</th>
						<th className={TH}>Calendário</th>
						<th className={TH}>Situação</th>
						<th className={TH}>Última sincronização</th>
					</tr>
				</thead>
				<tbody>
					{vinculos.map((v) => {
						const e = ESTADO[v.status] ?? ESTADO.error;
						return (
							<tr key={v.id} className="border-b border-hairline-soft align-top">
								<td className="py-md text-body-sm text-ink">{v.profissional}</td>
								<td className="py-md text-body-sm text-ink-body">{v.externalCalendarId}</td>
								<td className="py-md">
									<span className={`text-caption-sm ${e?.classe}`}>{e?.rotulo}</span>
									{v.lastError ? (
										<span className="block text-micro text-muted mt-xxs max-w-[36ch]">
											{v.lastError}
										</span>
									) : null}
								</td>
								<td className="py-md text-caption-sm text-muted tabular-nums whitespace-nowrap">
									{v.lastSyncedAt ? QUANDO.format(new Date(v.lastSyncedAt)) : "—"}
								</td>
							</tr>
						);
					})}
					{vinculos.length === 0 ? (
						<tr>
							<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
								Nenhum calendário conectado ainda.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>
		</>
	);
}

const TH = "text-left text-micro text-muted font-medium py-sm";
