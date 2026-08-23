import { exigirClinica } from "@pelevia/app-kit";
import { profissionalDoUsuario, type TenantTx, withTenant } from "@pelevia/tenancy";
import { redirect } from "next/navigation";

/**
 * O portão do app da profissional.
 *
 * `comClinica` resolve a clínica; falta resolver **quem** — o app é de uma
 * pessoa, não da recepção. Todo caminho daqui passa por `comoProfissional`, e
 * o `professionalId` que sai daqui é o único usado nas consultas: filtrar por
 * profissional no SQL é o que impede a agenda de uma colega aparecer por um
 * descuido de tela.
 */

export interface ContextoDaProfissional {
	userId: string;
	tenantId: string;
	professionalId: string;
}

export async function comoProfissional<T>(
	fn: (tx: TenantTx, ctx: ContextoDaProfissional) => Promise<T>,
): Promise<T> {
	const ctx = await exigirClinica();

	/**
	 * Duas transações de propósito.
	 *
	 * `redirect()` do Next funciona lançando; lançar de dentro de uma
	 * transação aberta a aborta como se fosse erro de banco. Resolver quem é a
	 * profissional primeiro, e só então abrir a transação do trabalho, custa
	 * uma ida a mais e evita desvio de fluxo passando por dentro do banco.
	 */
	const professionalId = await withTenant(ctx.tenantId, (tx) =>
		profissionalDoUsuario(tx, ctx.userId),
	);

	/**
	 * Login válido que não é de uma profissional ativa não vê tela vazia: vai
	 * para o sistema principal. Recepção e financeiro trabalham lá.
	 */
	if (!professionalId) redirect("/sem-agenda");

	return withTenant(ctx.tenantId, (tx) =>
		fn(tx, { userId: ctx.userId, tenantId: ctx.tenantId, professionalId }),
	);
}
