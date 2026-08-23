import type { EventoDeEntrega } from "@pelevia/ports";
import {
	clinicaDaReferencia,
	processarResposta,
	registrarEvento,
	withTenant,
} from "@pelevia/tenancy";
import { canalOficial } from "../../../../lib/mensagem";

/**
 * O webhook da Meta.
 *
 * Mesma ordem do Asaas e pelo mesmo motivo: **assinatura primeiro, clínica
 * depois**. Um corpo não verificado que já consulta `external_refs` vira um
 * oráculo — quem souber o formato descobre quais números existem cronometrando
 * a resposta.
 *
 * A assinatura é conferida com o `app secret` **da nossa aplicação na Meta**,
 * que é um só para todas as clínicas. A clínica sai depois, do
 * `phone_number_id` que vem no corpo, por `external_refs`. Não há outro
 * caminho: procurar a mensagem varrendo schemas seria uma consulta por clínica
 * a cada entrega.
 */

export async function POST(req: Request): Promise<Response> {
	const corpo = await req.text();
	const cabecalhos: Record<string, string> = {};
	req.headers.forEach((v, k) => {
		cabecalhos[k.toLowerCase()] = v;
	});

	const eventos = canalOficial().lerWebhook(corpo, cabecalhos);
	/**
	 * 200 mesmo recusando. Erro faz a Meta reentregar para sempre um corpo que
	 * nunca vai ser aceito, e depois de algumas falhas ela desativa o webhook
	 * inteiro — aí a clínica para de receber entrega de tudo.
	 */
	if (!eventos || eventos.length === 0) return new Response("ignorado", { status: 200 });

	/**
	 * Agrupado por destino: um corpo da Meta pode trazer eventos de mais de um
	 * número, e portanto de mais de uma clínica. Uma transação por evento
	 * abriria uma conexão por entrega num pico.
	 */
	const porDestino = new Map<string, EventoDeEntrega[]>();
	for (const e of eventos) {
		const lista = porDestino.get(e.destino) ?? [];
		lista.push(e);
		porDestino.set(e.destino, lista);
	}

	for (const [destino, lista] of porDestino) {
		const tenantId = await clinicaDaReferencia("meta", destino);
		/** Número de teste do painel, clínica removida, reentrega antiga. */
		if (!tenantId) continue;

		const respostas = await withTenant(tenantId, async (tx) => {
			const aEnviar: Array<{ para: string; corpo: string }> = [];

			for (const e of lista) {
				if (e.tipo === "replied") {
					await registrarEvento(tx, {
						providerId: e.referencia,
						tipo: "replied",
						quando: e.quando,
					});

					/**
					 * A saída é resolvida **aqui**, no momento em que a mensagem chega.
					 * Deixar para a varredura da noite significaria uma noite inteira
					 * de mensagens saindo depois de a pessoa ter pedido para parar.
					 */
					const r = await processarResposta(tx, {
						telefone: e.de,
						texto: e.texto,
						canal: "whatsapp_cloud",
					});
					if (r.responder) aEnviar.push({ para: e.de, corpo: r.responder });
					continue;
				}

				await registrarEvento(tx, {
					providerId: e.referencia,
					tipo: e.tipo,
					quando: e.quando,
					motivo: e.tipo === "failed" ? e.motivo : undefined,
				});
			}

			return aEnviar;
		});

		/**
		 * O envio é feito **fora** da transação. Uma chamada de rede segurando uma
		 * transação aberta é como um provedor lento vira contenção de banco.
		 */
		for (const r of respostas) {
			await canalOficial()
				.enviar({ para: r.para, corpo: r.corpo, template: null, referencia: `saida:${r.para}` })
				/**
				 * Falhar aqui não desfaz a saída: ela já está gravada. A confirmação
				 * é cortesia; o desligamento é a obrigação.
				 */
				.catch(() => {});
		}
	}

	return new Response("ok", { status: 200 });
}
