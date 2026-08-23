import { momentoDaChave } from "@pelevia/core";
import { arquivos } from "../../../lib/arquivos";
import { comoProfissional } from "../../../lib/pro";

/**
 * Serve a foto.
 *
 * A checagem que importa é a primeira linha do caminho: a chave começa pelo
 * schema da clínica, e só a clínica da sessão pode lê-la. Sem isso, adivinhar
 * um caminho seria ler foto clínica de outra clínica — o pior vazamento que
 * este sistema pode ter.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ chave: string[] }> }) {
	const { chave: partes } = await params;
	const chave = partes.join("/");

	return comoProfissional(async (_tx, ctx) => {
		if (partes[0] !== ctx.tenantId) {
			return new Response("não encontrado", { status: 404 });
		}
		if (momentoDaChave(chave) === null && !chave.includes("/clinico/")) {
			return new Response("não encontrado", { status: 404 });
		}

		const conteudo = await arquivos().ler(chave);
		if (!conteudo) return new Response("não encontrado", { status: 404 });

		return new Response(conteudo as BodyInit, {
			headers: {
				"content-type": tipoPor(chave),
				/**
				 * `private` e `no-store`: foto clínica não fica em cache de CDN
				 * nem em disco de proxy. O ganho de banda não paga o risco.
				 */
				"cache-control": "private, no-store",
				"content-disposition": "inline",
			},
		});
	});
}

function tipoPor(chave: string): string {
	if (chave.endsWith(".png")) return "image/png";
	if (chave.endsWith(".heic")) return "image/heic";
	if (chave.endsWith(".webp")) return "image/webp";
	return "image/jpeg";
}
