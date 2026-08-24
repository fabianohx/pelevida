"use server";

import { comClinica, exigirSessao } from "@pelevia/app-kit";
import { can } from "@pelevia/core";
import { gravarPreferencia, lerDefinicoes } from "@pelevia/tenancy";
import { CHAVE_DA_PREFERENCIA, limparPreferencia } from "./colunas";

/**
 * Guarda o layout da grade.
 *
 * `exigirSessao` e não `comClinica`: a preferência é da pessoa, fica no banco
 * de controle e não toca em dado de clínica nenhuma. Abrir uma transação de
 * tenant só para gravar quais colunas alguém escondeu seria carregar o
 * `search_path` sem ter o que proteger.
 *
 * O que chega do navegador passa por `limparPreferencia` antes de ser gravado.
 * O corpo de uma Server Action é entrada do usuário como qualquer outra, e
 * `jsonb` aceita o que mandarem.
 *
 * A exceção é a lista de campos personalizados: ela **precisa** vir do banco de
 * clínica, senão toda coluna criada pela clínica seria descartada como
 * desconhecida na hora de gravar — a pessoa esconderia a coluna, a tela
 * obedeceria, e ao recarregar ela voltaria. Custa uma consulta pequena por
 * salvamento, que já vem com atraso de 800ms na tela.
 */
export async function salvarPreferencia(bruta: unknown): Promise<void> {
	const s = await exigirSessao();
	const definicoes = await comClinica("registry.read", (tx, ctx) =>
		lerDefinicoes(tx, { podeClinico: can(ctx.role, "clinical.read") }),
	);
	await gravarPreferencia(s.userId, CHAVE_DA_PREFERENCIA, limparPreferencia(bruta, definicoes));
}
