"use server";

import { comClinica } from "@pelevia/app-kit";
import { criarAgenteDeConversa, garantirPrimeiroAgente } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

/**
 * Criar um agente, e nada mais.
 *
 * O agente nasce com nome e um parágrafo do que ele faz. As três escolhas do
 * pedido — conhecimento, jeito de falar e regras — **não** entram aqui: cada uma
 * é uma tela, e a criação leva direto para elas. Um formulário que pedisse tudo
 * de uma vez faria a dona enfrentar um upload de conversa antes de saber se
 * quer mesmo este agente.
 */

export interface Resposta {
	erro?: string;
}

export async function criarAgente(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const nome = String(form.get("nome") ?? "").trim();
	const prompt = String(form.get("prompt") ?? "").trim();

	if (nome === "") return { erro: "Dê um nome a ele." };

	const id = await comClinica("agents.write", async (tx) => {
		/**
		 * A frota nunca fica vazia com um agente criado à mão dentro dela: se a
		 * semente ainda não nasceu, ela nasce agora, antes — senão o primeiro
		 * agente da clínica seria este, e ele nasceria fora do canal, deixando o
		 * WhatsApp sem ninguém e sem nada na tela dizendo por quê.
		 */
		await garantirPrimeiroAgente(tx);
		return criarAgenteDeConversa(tx, { nome, prompt });
	});

	/** O trilho lista a frota inteira, em toda navegação dentro do módulo. */
	revalidatePath("/agentes", "layout");
	redirect(`/agentes/${id}`);
}
