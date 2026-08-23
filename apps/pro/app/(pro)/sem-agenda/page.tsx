import { exigirSessao } from "@pelevia/app-kit";

export const metadata = { title: "Sem agenda · Pelevia" };

/**
 * Quem entra aqui tem login válido e não é profissional ativa.
 *
 * Recepção e financeiro trabalham no sistema principal. Mostrar tela vazia
 * faria a pessoa achar que o app quebrou; dizer onde ela deve estar resolve.
 */
export default async function SemAgenda() {
	await exigirSessao();
	return (
		<main className="mx-auto max-w-[560px] px-lg pt-section">
			<h1 className="m-0 text-display-lg font-semibold tracking-[-0.3px]">Sem agenda por aqui</h1>
			<p className="mt-md text-body-sm text-muted">
				Este app é da agenda de atendimento. Seu acesso é de recepção ou administração — use o
				sistema no computador.
			</p>
		</main>
	);
}
