"use server";

import { comClinica } from "@pelevia/app-kit";
import { criarFonte, marcarParaReindexar } from "@pelevia/tenancy";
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

/**
 * Cadastra um link no acervo.
 *
 * A fonte entra em `pending` e **não é lida aqui**. Baixar o link dentro da
 * ação prenderia o request pelo tempo do servidor do outro lado responder, e
 * um link lento viraria uma tela travada. Quem lê é o worker do acervo.
 *
 * A validação do endereço acontece duas vezes de propósito: aqui, para a
 * pessoa ver o erro na hora; e no worker, que é quem de fato abre a conexão e
 * onde a trava contra endereço interno tem que estar. Validar só na tela seria
 * validar no lado que o atacante controla.
 */
export async function adicionarLink(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const url = String(form.get("url") ?? "").trim();
	const titulo = String(form.get("titulo") ?? "").trim();

	if (!url) return { erro: "Cole o endereço da página." };
	if (!titulo) return { erro: "Dê um nome para saber o que é depois." };

	let endereco: URL;
	try {
		endereco = new URL(url);
	} catch {
		return { erro: "Endereço inválido. Comece com https://" };
	}
	if (endereco.protocol !== "http:" && endereco.protocol !== "https:") {
		return { erro: "Só endereço http ou https." };
	}

	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, { especie: "link", titulo, localizador: endereco.toString() }),
	);
	revalidatePath("/base");

	return { feito: "Na fila. A leitura começa em alguns segundos." };
}

/**
 * Grava ou substitui o prompt-mestre.
 *
 * Também entra em `pending`: texto colado pela clínica é um caminho novo até o
 * modelo, e a regra 9 não abre exceção por ser curto. O classificador roda
 * nele como roda em qualquer documento.
 */
export async function salvarPrompt(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const corpo = String(form.get("corpo") ?? "").trim();
	if (!corpo) return { erro: "Escreva alguma coisa." };

	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, { especie: "prompt", titulo: "Prompt-mestre", corpo }),
	);
	revalidatePath("/base");

	return { feito: "Na fila. Vai valer assim que for lido." };
}
