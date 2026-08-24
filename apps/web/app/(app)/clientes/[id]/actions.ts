"use server";

import { comClinica } from "@pelevia/app-kit";
import { can, validarValores } from "@pelevia/core";
import { gravarValores, lerDefinicoes } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * Os campos personalizados de uma cliente.
 *
 * O que faz esta ação existir em vez de um `update` direto: a lista de campos
 * que quem está salvando **pode** escrever é lida do banco na mesma transação,
 * e é ela que decide o que a mescla toca. O formulário não é fonte de verdade
 * sobre isso — o corpo de uma Server Action é entrada do usuário, e uma chave
 * clínica enfiada nele por quem não deveria vê-la tem que ser recusada, não
 * ignorada.
 */

export interface EstadoDosCampos {
	/** Por chave de campo, em português de clínica. */
	rejeicoes?: Record<string, string>;
	erro?: string;
	ok?: boolean;
}

const EXPLICACAO: Record<string, string> = {
	faltando: "Este campo é obrigatório.",
	tipo_errado: "O valor não está no formato deste campo.",
	opcao_invalida: "Escolha uma das opções da lista.",
	campo_desconhecido: "Este campo não existe mais.",
	campo_arquivado: "Este campo foi arquivado e não aceita mais alterações.",
};

export async function salvarCampos(_e: EstadoDosCampos, form: FormData): Promise<EstadoDosCampos> {
	const clienteId = String(form.get("clienteId") ?? "");
	if (!clienteId) return { erro: "Ficha não identificada." };

	try {
		await comClinica("registry.write", async (tx, ctx) => {
			const editaveis = await lerDefinicoes(tx, { podeClinico: can(ctx.role, "clinical.read") });

			/**
			 * Só as chaves que existem para este autor entram. Um campo a mais no
			 * corpo do formulário viraria `campo_desconhecido` e derrubaria o
			 * salvamento inteiro — inclusive quando o campo a mais é um clínico
			 * legítimo que este autor não pode ver.
			 */
			const entrada: Record<string, unknown> = {};
			for (const d of editaveis) {
				const v = form.get(d.id);
				if (v !== null) entrada[d.id] = v;
			}

			const r = validarValores(editaveis, entrada);
			if (!r.ok) {
				const rejeicoes: Record<string, string> = {};
				for (const x of r.rejeicoes) {
					rejeicoes[x.campo] ??= EXPLICACAO[x.motivo] ?? "Valor inválido.";
				}
				throw new ValoresRejeitados(rejeicoes);
			}

			await gravarValores(tx, clienteId, editaveis, r.valores);
		});
	} catch (e) {
		/**
		 * Sair pela exceção e não pelo retorno: `comClinica` devolve o que a
		 * função devolver, e um retorno faria a transação commitar.
		 */
		if (e instanceof ValoresRejeitados) return { rejeicoes: e.rejeicoes };
		throw e;
	}

	revalidatePath(`/clientes/${clienteId}`);
	revalidatePath("/clientes");
	return { ok: true };
}

class ValoresRejeitados extends Error {
	constructor(readonly rejeicoes: Record<string, string>) {
		super("valores rejeitados");
	}
}
