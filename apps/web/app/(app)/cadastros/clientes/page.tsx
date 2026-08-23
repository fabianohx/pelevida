import { comClinica } from "@pelevia/app-kit";
import { formatCPF, formatPhoneBR } from "@pelevia/core";
import { FormularioCliente } from "./formulario";

export const metadata = { title: "Clientes · Pelevia" };

export default async function Clientes() {
	const linhas = await comClinica("registry.read", async (tx) =>
		tx
			.selectFrom("clients")
			.select(["id", "name", "phone_e164", "cpf", "consent_contact", "opted_out_at"])
			.orderBy("name")
			.limit(200)
			.execute(),
	);

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Clientes</h1>
				<span className="text-caption-sm text-muted ml-auto tabular-nums">
					{linhas.length} {linhas.length === 1 ? "pessoa" : "pessoas"}
				</span>
			</div>

			<div className="grid grid-cols-[minmax(0,1fr)_360px] gap-section mt-lg items-start">
				<table className="w-full border-collapse">
					<thead>
						<tr className="border-b border-hairline">
							<th className="text-left text-micro text-muted font-medium py-sm">Nome</th>
							<th className="text-left text-micro text-muted font-medium py-sm">Telefone</th>
							<th className="text-left text-micro text-muted font-medium py-sm">CPF</th>
							<th className="text-left text-micro text-muted font-medium py-sm">Contato</th>
						</tr>
					</thead>
					<tbody>
						{linhas.map((c) => (
							<tr key={c.id} className="border-b border-hairline-soft hover:bg-surface-soft">
								<td className="h-row-default text-body-sm text-ink">{c.name}</td>
								<td className="h-row-default text-body-sm text-ink-body tabular-nums">
									{formatPhoneBR(c.phone_e164)}
								</td>
								<td className="h-row-default text-body-sm text-ink-body tabular-nums">
									{c.cpf ? formatCPF(c.cpf) : "—"}
								</td>
								<td className="h-row-default text-caption-sm">
									{c.opted_out_at ? (
										<span className="text-error">saiu</span>
									) : c.consent_contact ? (
										<span className="text-ink-body">autorizado</span>
									) : (
										<span className="text-muted-soft">sem consentimento</span>
									)}
								</td>
							</tr>
						))}
						{linhas.length === 0 ? (
							<tr>
								<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
									Nenhuma cliente ainda. Cadastre a primeira ao lado.
								</td>
							</tr>
						) : null}
					</tbody>
				</table>

				<FormularioCliente />
			</div>
		</>
	);
}
