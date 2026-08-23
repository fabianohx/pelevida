import { aposCobranca, aposFalha } from "@pelevia/core";
import {
	cancelarMensalidade,
	clinicaDaReferencia,
	gravarEvento,
	mensalidadePorAssinatura,
	registrarCobranca,
	withTenant,
} from "@pelevia/tenancy";
import { cobranca } from "../../../../lib/cobranca";

/**
 * O webhook do Asaas.
 *
 * A ordem importa e é a do spec: **assinatura primeiro, tenant depois**. Um
 * corpo não verificado que já dispara consulta a `external_refs` vira um
 * oráculo — quem souber o formato descobre quais ids de assinatura existem
 * cronometrando a resposta.
 *
 * Não passa por `exigirSessao`: webhook não tem sessão, por definição. É por
 * isso que o portão de clínica isenta a pasta de webhooks — e é
 * por isso que a resolução por `external_refs` aqui não é opcional.
 */

export async function POST(req: Request): Promise<Response> {
	const corpo = await req.text();
	const cabecalhos: Record<string, string> = {};
	req.headers.forEach((v, k) => {
		cabecalhos[k.toLowerCase()] = v;
	});

	const evento = cobranca().lerWebhook(corpo, cabecalhos);
	/**
	 * 200 mesmo recusando. Devolver erro faz o Asaas reentregar para sempre um
	 * corpo que nunca vai ser aceito — e o log de retentativa esconde a
	 * reentrega que importa.
	 */
	if (!evento) return new Response("ignorado", { status: 200 });

	const tenantId = await clinicaDaReferencia("asaas", evento.subscriptionId);
	if (!tenantId) return new Response("sem clínica", { status: 200 });

	await withTenant(tenantId, async (tx) => {
		const m = await mensalidadePorAssinatura(tx, evento.subscriptionId);
		if (!m) return;

		/**
		 * O evento é gravado **antes** da mudança de estado, e é ele que carrega
		 * a idempotência. Reentrega grava zero linhas e a função devolve
		 * `false`; sem isso, o mesmo pagamento concede crédito duas vezes.
		 */
		if (evento.tipo === "cobranca_confirmada") {
			const novo = await gravarEvento(tx, {
				membershipId: m.id,
				kind: "charged",
				amountCents: evento.valorCents,
				occurredAt: evento.quando,
				gatewayEventId: evento.eventId,
				payload: evento.bruto,
			});
			if (!novo) return;

			await registrarCobranca(tx, m.id, {
				...aposCobranca({ status: m.status, falhas: m.falhas }),
				motivo: null,
			});
			return;
		}

		if (evento.tipo === "cobranca_falhou") {
			const novo = await gravarEvento(tx, {
				membershipId: m.id,
				kind: "failed",
				amountCents: 0,
				occurredAt: evento.quando,
				gatewayEventId: evento.eventId,
				payload: evento.bruto,
			});
			if (!novo) return;

			/**
			 * A falha **não** vira mensagem para a cliente aqui. Dinheiro é tipo
			 * permanentemente manual (regra 6): a inadimplência aparece na tela e
			 * alguém decide o que dizer.
			 */
			await registrarCobranca(
				tx,
				m.id,
				aposFalha(
					{ status: m.status, falhas: m.falhas },
					evento.motivo ?? "Cobrança não autorizada",
				),
			);
			return;
		}

		await cancelarMensalidade(tx, m.id);
	});

	return new Response("ok", { status: 200 });
}
