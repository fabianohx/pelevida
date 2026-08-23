"use server";

import { comClinica } from "@pelevia/app-kit";
import { editarMensagem, enfileirarMensagem, lerRadar, resolverCard } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * As três decisões do card: aprovar, editar-e-aprovar, recusar.
 *
 * Todas em linha, todas numa ida ao servidor e numa transação só. Um modal
 * custaria dois cliques por card, e o card tem dez segundos de orçamento.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
}

export async function aprovar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	if (!id) return { erro: "Card não informado." };

	const r = await comClinica("radar.act", async (tx, ctx) => {
		const card = (await lerRadar(tx)).find((c) => c.id === id);
		if (!card) return { erro: "Esse card não está mais aberto." };

		if (!(await resolverCard(tx, id, "approved", ctx.userId))) {
			return { erro: "Esse card já foi resolvido." };
		}
		if (card.messageId) await enfileirarMensagem(tx, card.messageId);
		return { feito: "Enviando." };
	});

	revalidatePath("/radar");
	return r;
}

export async function editarEAprovar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	const corpo = String(form.get("corpo") ?? "").trim();
	if (!id) return { erro: "Card não informado." };
	if (corpo === "") return { erro: "A mensagem ficou vazia." };

	const r = await comClinica("radar.act", async (tx, ctx) => {
		const card = (await lerRadar(tx)).find((c) => c.id === id);
		if (!card) return { erro: "Esse card não está mais aberto." };
		if (!card.messageId) return { erro: "Esse card não tem mensagem." };

		/**
		 * Edita antes de resolver: se `resolverCard` recusar por corrida, a
		 * transação inteira volta atrás e a edição não fica órfã.
		 */
		await editarMensagem(tx, card.messageId, corpo);
		if (!(await resolverCard(tx, id, "edited", ctx.userId))) {
			return { erro: "Esse card já foi resolvido." };
		}
		await enfileirarMensagem(tx, card.messageId);
		return { feito: "Enviando com sua edição." };
	});

	revalidatePath("/radar");
	return r;
}

export async function recusar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	const motivo = String(form.get("motivo") ?? "").trim();
	if (!id) return { erro: "Card não informado." };
	/**
	 * O motivo é obrigatório. Recusa sem motivo é um número; com motivo é uma
	 * correção — e é o único jeito de o motor parar de sugerir o mesmo erro.
	 */
	if (motivo.length < 3) return { erro: "Diga por que não é uma boa hora." };

	const r = await comClinica("radar.act", async (tx, ctx) => {
		const resolvido = await resolverCard(tx, id, "rejected", ctx.userId, motivo);
		return resolvido ? { feito: "Recusado." } : { erro: "Esse card já foi resolvido." };
	});

	revalidatePath("/radar");
	return r;
}
