import { comClinica, exigirClinica } from "@pelevia/app-kit";
import { exportarClinica } from "@pelevia/tenancy";

/**
 * O export da clínica.
 *
 * **Grátis, self-service, desde o primeiro dia.** Sem pedido de suporte, sem
 * plano mínimo, sem carência. Uma clínica que não consegue sair é uma clínica
 * presa, e um sistema que prende para de melhorar — ele não precisa mais.
 *
 * `POST` e não `GET` de propósito: o export é a clínica inteira, e um `GET`
 * pode ser pré-carregado por um navegador, aparecer no histórico e ser servido
 * de cache. Um `POST` não.
 *
 * `clinic.settings` porque é a dona quem leva a clínica embora. A recepção não
 * baixa o histórico de todo mundo.
 */
export async function POST(): Promise<Response> {
	const ctx = await exigirClinica();

	const doc = await comClinica("clinic.settings", (tx) => exportarClinica(tx, new Date()));

	const nome = `pelevia-${ctx.tenantId}-${doc.geradoEm.slice(0, 10)}.json`;

	return new Response(JSON.stringify(doc, null, "\t"), {
		status: 200,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"content-disposition": `attachment; filename="${nome}"`,
			/** Dado de clínica não fica em cache de proxy nenhum. */
			"cache-control": "no-store",
		},
	});
}
