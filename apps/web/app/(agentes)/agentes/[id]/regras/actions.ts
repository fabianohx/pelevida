"use server";

import { comClinica } from "@pelevia/app-kit";
import { type EspecieDeRegra, RegraInvalidaError } from "@pelevia/core";
import { apagarRegra, criarRegra, ligarRegra } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * As regras, do lado do servidor.
 *
 * Três ações minúsculas, e todas revalidam **o casco**: o número de regras
 * ligadas aparece ao lado da seção no trilho, e o painel do ensaio mostra a
 * mesma lista. Uma regra acrescentada que não aparecesse no ensaio da aba ao
 * lado seria a tela discordando do prompt que acabou de ser montado.
 *
 * A ordem importa para o ensaio: gravar e revalidar antes de responder é o que
 * faz a **próxima** mensagem já usar a lista nova. É esse o "tempo real" — não
 * há estado paralelo no navegador que possa discordar do banco.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
}

export async function acrescentar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const agentId = String(form.get("agentId") ?? "");
	const tipo = form.get("tipo") === "dont" ? "dont" : ("do" as EspecieDeRegra);
	const texto = String(form.get("texto") ?? "");

	try {
		await comClinica("agents.write", (tx) => criarRegra(tx, { agentId, tipo, texto }));
	} catch (e) {
		/**
		 * O teto e o tamanho são validados no core, dentro da transação, e a
		 * mensagem já vem em português — ela foi escrita para esta tela. Repetir a
		 * regra aqui daria dois lugares para manter em acordo.
		 */
		if (e instanceof RegraInvalidaError) return { erro: e.message };
		throw e;
	}

	revalidatePath(`/agentes/${agentId}`, "layout");
	return { feito: "Acrescentada." };
}

/**
 * As duas não devolvem nada, e a ausência é a decisão.
 *
 * O repositório devolve um booleano — ele diz se a linha existia —, e a tela
 * não tem o que fazer com ele: o `where agent_id` só recusa id de outro agente,
 * que na tela é impossível, e a revalidação já traz de volta o estado de
 * verdade. Um `boolean` de retorno que ninguém lê é uma promessa de tratamento
 * que não existe.
 */
export async function alternarRegra(agentId: string, id: string, ligada: boolean): Promise<void> {
	await comClinica("agents.write", (tx) => ligarRegra(tx, { agentId, id, ligada }));
	revalidatePath(`/agentes/${agentId}`, "layout");
}

export async function removerRegra(agentId: string, id: string): Promise<void> {
	await comClinica("agents.write", (tx) => apagarRegra(tx, { agentId, id }));
	revalidatePath(`/agentes/${agentId}`, "layout");
}
