"use server";

import { comClinica } from "@pelevia/app-kit";
import { concedivelPorTenant, isCapability, TETO_DE_TOKENS_PADRAO } from "@pelevia/core";
import { criarAgente, editarAgente, trocarCapacidades } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * Criar e editar agentes da clínica.
 *
 * Capacidade que a plataforma não concede é **filtrada aqui também**, e não só
 * escondida na tela. Um `POST` montado à mão é o caminho mais curto entre uma
 * caixa desabilitada e um agente lendo prontuário.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
}

function capacidadesDoFormulario(form: FormData): { ok: true; lista: string[] } | Resposta {
	const brutas = form.getAll("capacidade").map(String);

	for (const c of brutas) {
		if (!isCapability(c)) return { erro: `Capacidade desconhecida: ${c}.` };
		if (!concedivelPorTenant(c)) {
			/**
			 * A recusa diz o nome. Uma mensagem genérica faria a clínica achar que
			 * é bug, e a próxima ação seria abrir chamado em vez de entender o
			 * trilho.
			 */
			return { erro: `A plataforma não concede "${c}" a nenhum agente de clínica.` };
		}
	}
	return { ok: true, lista: brutas };
}

export async function criar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const nome = String(form.get("nome") ?? "").trim();
	const prompt = String(form.get("prompt") ?? "").trim();
	if (nome === "") return { erro: "O agente precisa de um nome." };

	const caps = capacidadesDoFormulario(form);
	if (!("ok" in caps)) return caps;

	await comClinica("agents.write", (tx) =>
		criarAgente(tx, {
			nome,
			prompt,
			// biome-ignore lint/suspicious/noExplicitAny: já validado por isCapability
			capacidades: caps.lista as any,
			tetoDeTokens: TETO_DE_TOKENS_PADRAO,
		}),
	);

	revalidatePath("/piloto/agentes");
	return { feito: "Agente criado." };
}

export async function editar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("agentId") ?? "");
	const nome = String(form.get("nome") ?? "").trim();
	const prompt = String(form.get("prompt") ?? "").trim();
	const ligado = form.get("ligado") === "on";
	if (!id) return { erro: "Agente não informado." };
	if (nome === "") return { erro: "O agente precisa de um nome." };

	const caps = capacidadesDoFormulario(form);
	if (!("ok" in caps)) return caps;

	const r = await comClinica("agents.write", async (tx) => {
		/**
		 * `editarAgente` filtra por `provenance = 'tenant'`. Um id de embutido
		 * chega aqui e não encontra linha — embutido é somente leitura, e a
		 * garantia é a consulta, não a tela.
		 */
		if (
			!(await editarAgente(tx, id, { nome, prompt, ligado, tetoDeTokens: TETO_DE_TOKENS_PADRAO }))
		) {
			return { erro: "Este agente é da plataforma e não pode ser editado." };
		}
		// biome-ignore lint/suspicious/noExplicitAny: já validado por isCapability
		await trocarCapacidades(tx, id, caps.lista as any);
		return { feito: "Agente atualizado." };
	});

	revalidatePath("/piloto/agentes");
	return r;
}
