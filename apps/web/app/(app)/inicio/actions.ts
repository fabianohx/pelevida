"use server";

import { comClinica } from "@pelevia/app-kit";
import { confirmarServico, semearServicos } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

export interface Resposta {
	erro?: string;
	feito?: string;
}

/**
 * Põe o catálogo de partida na clínica.
 *
 * Idempotente do lado do banco: rodar duas vezes não duplica. É importante
 * porque este botão fica numa tela que a pessoa recarrega.
 */
export async function semear(): Promise<Resposta> {
	const n = await comClinica("clinic.settings", (tx) => semearServicos(tx));
	revalidatePath("/inicio");
	return n === 0
		? { erro: "A clínica já tem serviços cadastrados." }
		: { feito: `${n} serviços cadastrados. Agora confira os intervalos.` };
}

/**
 * A clínica confirma um serviço.
 *
 * Confirmar marca como decisão da clínica **mesmo sem mudar o número**. É a
 * diferença entre "ninguém olhou" e "alguém olhou e concordou", e só a segunda
 * tira o serviço da lista de revisão.
 */
export async function confirmar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("id") ?? "");
	const dias = String(form.get("dias") ?? "").trim();
	const reais = String(form.get("reais") ?? "")
		.trim()
		.replace(",", ".");

	if (!id) return { erro: "Serviço não informado." };

	const intervaloDias = dias === "" ? null : Number(dias);
	if (intervaloDias !== null && (!Number.isInteger(intervaloDias) || intervaloDias <= 0)) {
		return { erro: "O intervalo é em dias inteiros, ou vazio para sem ciclo." };
	}

	const preco = Number(reais);
	if (!Number.isFinite(preco) || preco < 0) return { erro: "Preço inválido." };

	await comClinica("clinic.settings", (tx) =>
		confirmarServico(tx, id, { intervaloDias, precoCents: Math.round(preco * 100) }),
	);

	revalidatePath("/inicio");
	return { feito: "Confirmado." };
}
