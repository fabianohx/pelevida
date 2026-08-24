"use server";

import { comConvite } from "@pelevia/app-kit";
import { ehDecisao, estadoDoLink } from "@pelevia/core";
import { acharLink, registrarDecisao } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * A decisão da pessoa, gravada.
 *
 * **Esta ação é pública** — mora fora de `(app)` e não tem sessão. Ela passa
 * pelo `comConvite`, que é o portão de quem não tem login e tem um link: ele
 * confere a forma do id, exige clínica ativa, e só então abre a transação.
 * O que decide **de quem** é a linha é o token, e só ele.
 *
 * Por isso a ação não confia em nada do formulário além do token e da palavra
 * `granted`/`refused`. O id do link, o id da cliente e o que muda no cadastro
 * saem todos da linha que o token encontrou.
 */
export async function decidir(form: FormData): Promise<void> {
	const tenant = String(form.get("tenant") ?? "");
	const token = String(form.get("token") ?? "");
	const decisao = String(form.get("decisao") ?? "");

	if (!ehDecisao(decisao)) return;

	const agora = new Date();

	await comConvite(tenant, async (tx) => {
		const link = await acharLink(tx, token);
		/**
		 * O estado é conferido **dentro** da transação, e a gravação tem o
		 * `where decided_at is null`. Conferir fora deixaria a janela entre a
		 * leitura e a escrita, que é onde dois cliques rápidos viram duas
		 * respostas para a mesma pergunta.
		 */
		if (link === null || estadoDoLink(link, agora) !== "valido") return;
		await registrarDecisao(tx, link.id, decisao, agora);
	});

	revalidatePath(`/c/${tenant}/${token}`);
}
