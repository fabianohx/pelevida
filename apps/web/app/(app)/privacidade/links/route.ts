import { comClinica, exigirClinica } from "@pelevia/app-kit";
import { urlDoLink } from "@pelevia/core";
import { gerarLinks } from "@pelevia/tenancy";

/**
 * Gera os links e devolve a planilha, no mesmo clique.
 *
 * Tem que ser um clique só porque **o token existe uma vez**. O banco guarda o
 * resumo; o valor cru sai da memória quando esta resposta termina. Separar
 * "gerar" de "baixar" daria uma tela onde o segundo botão não tem o que baixar.
 *
 * `POST` e não `GET` porque a chamada **escreve**. Um `GET` que grava é o tipo
 * de endereço que um prefetch do navegador dispara sozinho, e o efeito aqui
 * seria uma leva de links emitidos porque alguém passou o mouse no botão.
 *
 * O `route.ts` mora dentro de `(app)`, mas **o layout não roda em route
 * handler** — a autenticação do grupo não vale aqui. Por isso `exigirClinica` e
 * `comClinica` estão escritos à mão, e é a única razão de eles aparecerem
 * juntos numa mesma função no produto inteiro.
 */
export async function POST(req: Request): Promise<Response> {
	const { tenantId } = await exigirClinica();
	const base = new URL(req.url).origin;

	const links = await comClinica("lgpd.handleRequest", (tx) => gerarLinks(tx, new Date()));

	/**
	 * Ponto e vírgula, e não vírgula: nome de cliente brasileiro tem vírgula com
	 * frequência ("Silva, Maria"), e o Excel em português abre `;` sem perguntar
	 * nada. O BOM é o que faz o acento aparecer certo lá.
	 */
	const linhas = [
		"nome;telefone;link",
		...links.map(
			(l) => `${csv(l.nome)};${csv(l.telefone ?? "")};${urlDoLink(base, tenantId, l.token)}`,
		),
	];

	return new Response(`﻿${linhas.join("\r\n")}\r\n`, {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition": `attachment; filename="links-de-consentimento.csv"`,
			/** Planilha com telefone e token não fica em cache de proxy nenhum. */
			"cache-control": "no-store",
		},
	});
}

function csv(v: string): string {
	return /[;"\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
}
