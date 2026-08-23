import { comClinica } from "@pelevia/app-kit";
import { alternarPrivacidade } from "../actions";
import { FormularioServico } from "./formulario";

export const metadata = { title: "Serviços · Pelevia" };

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const FONTE: Record<string, string> = {
	clinical: "clínica",
	market: "prática de mercado",
	clinic: "definido aqui",
};

export default async function Servicos() {
	const linhas = await comClinica("registry.read", async (tx) =>
		tx
			.selectFrom("services")
			.select([
				"id",
				"name",
				"display_name",
				"duration_minutes",
				"price_cents",
				"return_interval_days",
				"interval_source",
				"privacy_class",
				"active",
			])
			.orderBy("name")
			.execute(),
	);

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Serviços</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Três campos aqui alimentam o motor: o <b className="text-ink">ciclo de retorno</b> diz
				quando a cliente precisa voltar, o <b className="text-ink">nome de exibição</b> é o que ela
				lê na mensagem, e a <b className="text-ink">privacidade</b> decide se o tratamento pode ser
				citado.
			</p>

			<div className="grid grid-cols-[minmax(0,1fr)_360px] gap-section mt-lg items-start">
				<table className="w-full border-collapse">
					<thead>
						<tr className="border-b border-hairline">
							<th className="text-left text-micro text-muted font-medium py-sm">Serviço</th>
							<th className="text-right text-micro text-muted font-medium py-sm">Preço</th>
							<th className="text-right text-micro text-muted font-medium py-sm">Retorno</th>
							<th className="text-left text-micro text-muted font-medium py-sm pl-base">
								Privacidade
							</th>
						</tr>
					</thead>
					<tbody>
						{linhas.map((s) => (
							<tr key={s.id} className="border-b border-hairline-soft hover:bg-surface-soft">
								<td className="h-row-default text-body-sm text-ink">
									{s.display_name ?? s.name}
									{s.display_name ? (
										<span className="block text-micro text-muted-soft">{s.name}</span>
									) : null}
									{!s.active ? (
										<span className="block text-micro text-muted-soft">inativo</span>
									) : null}
								</td>
								<td className="h-row-default text-body-sm text-ink text-right tabular-nums">
									{brl.format(Number(s.price_cents) / 100)}
								</td>
								<td className="h-row-default text-right tabular-nums">
									{s.return_interval_days ? (
										<>
											<span className="text-body-sm text-ink">{s.return_interval_days}d</span>
											<span className="block text-micro text-muted-soft">
												{FONTE[s.interval_source] ?? s.interval_source}
											</span>
										</>
									) : (
										<span className="text-body-sm text-muted-soft">sem ciclo</span>
									)}
								</td>
								<td className="h-row-default pl-base">
									<form action={alternarPrivacidade}>
										<input type="hidden" name="id" value={s.id} />
										<input type="hidden" name="privacyClass" value={s.privacy_class} />
										<button
											type="submit"
											title="Trocar. Sensível nunca vira assunto de mensagem."
											className={`h-xl px-md rounded-full text-badge font-medium border transition-colors ${
												s.privacy_class === "sensitive"
													? "border-luxe text-luxe hover:bg-surface-soft"
													: "border-hairline text-muted hover:border-border-strong"
											}`}
										>
											{s.privacy_class === "sensitive" ? "sensível" : "pode citar"}
										</button>
									</form>
								</td>
							</tr>
						))}
						{linhas.length === 0 ? (
							<tr>
								<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
									Nenhum serviço ainda.
								</td>
							</tr>
						) : null}
					</tbody>
				</table>

				<FormularioServico />
			</div>
		</>
	);
}
