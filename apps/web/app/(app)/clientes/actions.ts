"use server";

import { exigirSessao } from "@pelevia/app-kit";
import { gravarPreferencia } from "@pelevia/tenancy";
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
 */
export async function salvarPreferencia(bruta: unknown): Promise<void> {
	const s = await exigirSessao();
	await gravarPreferencia(s.userId, CHAVE_DA_PREFERENCIA, limparPreferencia(bruta));
}
