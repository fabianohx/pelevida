"use server";

import { comClinica } from "@pelevia/app-kit";
import { limparPainel } from "@pelevia/core";
import { gravarPainel } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * Guarda o painel da clínica.
 *
 * `limparPainel` antes de gravar: o corpo de uma Server Action é entrada do
 * usuário como qualquer outra, e um id fora do catálogo viraria uma linha que
 * nenhuma tela sabe desenhar.
 */
export async function salvarPainel(bruto: unknown): Promise<void> {
	await comClinica("clinic.settings", (tx) => gravarPainel(tx, limparPainel(bruto)));
	revalidatePath("/caixa/painel");
}
