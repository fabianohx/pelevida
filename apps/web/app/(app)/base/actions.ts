"use server";

import { comClinica } from "@pelevia/app-kit";
import { marcarParaReindexar } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

export interface Resposta {
	erro?: string;
	feito?: string;
}

/**
 * Põe a fonte de volta na fila.
 *
 * **Uma ação, e os trechos antigos ficam.** O agente continua sabendo do
 * documento enquanto a releitura roda; apagar antes daria uma janela em que ele
 * responde sem aquilo e ninguém liga os dois fatos.
 */
export async function reindexar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("sourceId") ?? "");
	if (!id) return { erro: "Fonte não informada." };

	const marcada = await comClinica("corpus.write", (tx) => marcarParaReindexar(tx, id));
	revalidatePath("/base");

	return marcada
		? { feito: "Na fila para reler." }
		: { erro: "Esta fonte já está sendo lida agora." };
}
