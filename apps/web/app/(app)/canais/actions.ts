"use server";

import { comClinica } from "@pelevia/app-kit";
import {
	conectarCanalOficial,
	conectarCanalQr,
	hashDoTexto,
	lerTextoDeRiscoAtual,
	publicarTextoDeRisco,
	registrarReferencia,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { TEXTO_DE_RISCO, VERSAO_DO_TEXTO_DE_RISCO } from "./texto-de-risco";

export interface Resposta {
	erro?: string;
	feito?: string;
}

const E164 = /^\+55\d{10,11}$/;

/**
 * De onde veio o aceite.
 *
 * É metade da prova, e a metade que ninguém lembra de guardar. Sem IP, o
 * registro diz que "alguém logado como a dona aceitou"; com IP, diz de onde.
 */
async function ipDeQuemPediu(): Promise<string | null> {
	const h = await headers();
	const encaminhado = h.get("x-forwarded-for");
	/** O primeiro da lista é o cliente; o resto são os proxies do caminho. */
	const bruto = encaminhado?.split(",")[0]?.trim() || h.get("x-real-ip");
	if (!bruto) return null;
	/** IPv6 mapeado vem como `::ffff:1.2.3.4`; o `inet` do Postgres aceita os dois. */
	return bruto.replace(/^\[|\]$/g, "");
}

export async function conectarOficial(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const telefone = String(form.get("telefone") ?? "").trim();
	const providerId = String(form.get("providerId") ?? "").trim();
	if (!E164.test(telefone)) return { erro: "Telefone no formato +55DDDNÚMERO." };
	if (!/^\d{5,}$/.test(providerId)) {
		return { erro: "O ID do número vem do painel da Meta e é só de dígitos." };
	}

	const ctx = await comClinica("clinic.settings", async (tx, c) => {
		await conectarCanalOficial(tx, {
			telefone,
			providerId,
			secretRef: `sm://meta/${telefone}`,
		});
		return c;
	});

	/**
	 * A tradução `phone_number_id → clínica` fica no banco de controle, e é
	 * gravada **agora**, não no primeiro envio. Um webhook que chegue antes dela
	 * não acha ninguém e é descartado com 200 — perdido em silêncio.
	 *
	 * Não é a mesma transação porque são bancos diferentes; se esta escrita
	 * falhar, a tela mostra o canal cadastrado e os webhooks não chegam, que é
	 * exatamente o que a mensagem de erro abaixo diz.
	 */
	await registrarReferencia("meta", providerId, ctx.tenantId);

	revalidatePath("/canais");
	return { feito: "Canal oficial cadastrado. Falta autorizar na Meta." };
}

/**
 * Conecta o canal por QR — e só existe **com** o aceite.
 *
 * Não há ação separada de "aceitar depois". Ela abriria uma janela em que o
 * canal existe sem a decisão ter sido tomada, e o `check` do banco recusaria a
 * linha de qualquer forma.
 */
export async function conectarPorQr(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const telefone = String(form.get("telefone") ?? "").trim();
	const aceitou = form.get("aceite") === "on";
	const versaoLida = Number(form.get("versao") ?? 0);

	if (!E164.test(telefone)) return { erro: "Telefone no formato +55DDDNÚMERO." };
	if (!aceitou) return { erro: "Marque o aceite para continuar." };

	/**
	 * A versão que a tela mostrou tem que ser a que está no código agora. Se o
	 * texto mudou entre carregar a página e clicar, o aceite é de outro texto —
	 * e um aceite de outro texto não prova nada.
	 */
	if (versaoLida !== VERSAO_DO_TEXTO_DE_RISCO) {
		return { erro: "O texto de risco mudou. Recarregue a página e leia de novo." };
	}

	const ip = await ipDeQuemPediu();
	if (!ip) return { erro: "Não foi possível registrar de onde veio o aceite. Tente de novo." };

	const r = await comClinica("clinic.settings", async (tx, ctx) => {
		/**
		 * Publica a versão atual se ainda não estiver no banco. O texto vive em
		 * código, mas o **corpo aceito** tem que estar guardado: código muda, e a
		 * prova precisa sobreviver ao deploy seguinte.
		 */
		const atual = await lerTextoDeRiscoAtual(tx);
		if (!atual || atual.versao < VERSAO_DO_TEXTO_DE_RISCO) {
			await publicarTextoDeRisco(tx, VERSAO_DO_TEXTO_DE_RISCO, TEXTO_DE_RISCO);
		} else if (!atual.hash.equals(hashDoTexto(TEXTO_DE_RISCO))) {
			/**
			 * A versão do código e a do banco divergiram: alguém editou o texto sem
			 * subir a versão. Recusa é a única saída honesta — gravar aqui daria um
			 * hash que não corresponde a nenhum texto.
			 */
			return {
				erro: "O texto de risco no banco não confere com o do sistema. Fale com o suporte.",
			};
		}

		await conectarCanalQr(tx, { telefone, aceite: { userId: ctx.userId, ip } });
		return { feito: "Canal conectado. Leia o QR Code no celular para autorizar." };
	});

	revalidatePath("/canais");
	return r;
}
