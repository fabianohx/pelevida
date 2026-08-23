import { lerSessao } from "@pelevia/app-kit";
import { tenantsForUser } from "@pelevia/tenancy";
import { redirect } from "next/navigation";
import { escolherClinica } from "../actions";

export const metadata = { title: "Escolher clínica · Pelevia" };

export default async function Clinicas() {
	const s = await lerSessao();
	if (!s) redirect("/login");

	const clinicas = await tenantsForUser(s.userId);
	const ativas = clinicas.filter((c) => c.status === "active");

	return (
		<main className="min-h-screen grid place-items-center px-lg">
			<div className="w-full max-w-[420px] flex flex-col gap-lg">
				<h1 className="text-display-lg font-semibold tracking-[-0.3px] m-0">Qual clínica?</h1>

				<ul className="flex flex-col gap-sm list-none p-0 m-0">
					{ativas.map((c) => (
						<li key={c.tenantId}>
							<form action={escolherClinica}>
								<input type="hidden" name="tenantId" value={c.tenantId} />
								<button
									type="submit"
									className="w-full flex items-baseline gap-md h-row-roomy px-base
									           border border-hairline-soft rounded-md text-left
									           hover:bg-surface-soft transition-colors"
								>
									<span className="text-body-sm text-ink font-medium">{c.tenantName}</span>
									<span className="text-micro text-muted ml-auto">{c.role}</span>
								</button>
							</form>
						</li>
					))}
				</ul>

				{ativas.length === 0 ? (
					<p className="text-body-sm text-muted">
						Nenhuma clínica ativa ligada à sua conta. Fale com quem administra.
					</p>
				) : null}
			</div>
		</main>
	);
}
