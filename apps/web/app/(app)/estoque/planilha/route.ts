import { comClinica } from "@pelevia/app-kit";
import { gerarPlanilha } from "@pelevia/core";
import { lerLotes } from "@pelevia/tenancy";

/**
 * O estoque em planilha.
 *
 * Um `GET` e um clique. Sem confirmação, sem limite, sem "solicite seu
 * export": a clínica que não consegue tirar os próprios dados está presa, e
 * estar presa é o motivo pelo qual ela está trocando de sistema agora.
 *
 * `﻿` na frente é o BOM. Sem ele, o Excel abre o arquivo em Latin-1 e
 * "Radiofrequência" vira "RadiofrequÃªncia" — e a pessoa conclui que o sistema
 * exportou errado.
 */
export async function GET(): Promise<Response> {
	const csv = await comClinica("finance.read", async (tx) => gerarPlanilha(await lerLotes(tx)));
	const hoje = new Date().toISOString().slice(0, 10);

	return new Response(`﻿${csv}`, {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": `attachment; filename="estoque-${hoje}.csv"`,
			"cache-control": "private, no-store",
		},
	});
}
