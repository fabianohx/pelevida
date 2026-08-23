import { createHmac, timingSafeEqual } from "node:crypto";
import type {
	AssinaturaCriada,
	AssinaturaParaCriar,
	BillingProvider,
	EventoDeCobranca,
	TipoDeEventoDeCobranca,
} from "@pelevia/ports";
import { BillingError } from "@pelevia/ports";

/**
 * Asaas: cobrança recorrente, Pix e boleto.
 *
 * O transporte é injetado, como no adaptador do Google. Teste de adaptador que
 * precisa de rede é teste que não roda no CI e por isso não roda nunca.
 */

export type Transporte = (
	url: string,
	init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoAsaas {
	apiKey: string;
	/** O segredo do webhook, conferido antes de qualquer consulta. */
	webhookSecret: string;
	baseUrl?: string;
	transporte?: Transporte;
}

const PRODUCAO = "https://api.asaas.com/v3";

/**
 * Do vocabulário do Asaas para o nosso.
 *
 * Eventos que não estão aqui são ignorados de propósito: o Asaas manda dezenas
 * de tipos, e reagir a um que não se entende é agir por acidente.
 */
const EVENTOS: Record<string, TipoDeEventoDeCobranca> = {
	PAYMENT_CONFIRMED: "cobranca_confirmada",
	PAYMENT_RECEIVED: "cobranca_confirmada",
	PAYMENT_OVERDUE: "cobranca_falhou",
	PAYMENT_REFUSED: "cobranca_falhou",
	PAYMENT_CHARGEBACK_REQUESTED: "cobranca_falhou",
	SUBSCRIPTION_DELETED: "assinatura_cancelada",
};

export function asaas(opts: OpcoesDoAsaas): BillingProvider {
	const base = opts.baseUrl ?? PRODUCAO;
	const http: Transporte =
		opts.transporte ??
		(async (url, init) => {
			const r = await fetch(url, init);
			return { status: r.status, json: () => r.json() };
		});

	async function chamar(caminho: string, method: string, corpo?: unknown): Promise<unknown> {
		const r = await http(`${base}${caminho}`, {
			method,
			headers: {
				access_token: opts.apiKey,
				"content-type": "application/json",
			},
			body: corpo === undefined ? undefined : JSON.stringify(corpo),
		});

		if (r.status === 401 || r.status === 403) {
			throw new BillingError("configuracao_invalida", "A chave do Asaas não foi aceita.");
		}
		if (r.status === 404) {
			throw new BillingError("assinatura_nao_encontrada");
		}
		if (r.status >= 500) {
			throw new BillingError("gateway_indisponivel");
		}
		if (r.status >= 400) {
			throw new BillingError("cliente_recusado", await mensagemDoErro(r));
		}
		return r.json();
	}

	async function mensagemDoErro(r: { json: () => Promise<unknown> }): Promise<string> {
		try {
			const corpo = (await r.json()) as { errors?: Array<{ description?: string }> };
			/** A frase do Asaas é em português e serve para a tela. */
			return corpo.errors?.[0]?.description ?? "Cobrança recusada.";
		} catch {
			return "Cobrança recusada.";
		}
	}

	return {
		provider: "asaas",

		async criarCliente(dados) {
			const r = (await chamar("/customers", "POST", {
				name: dados.nome,
				cpfCnpj: dados.cpf ?? undefined,
				email: dados.email ?? undefined,
			})) as { id?: string };
			if (!r.id) throw new BillingError("cliente_recusado", "O Asaas não devolveu o cliente.");
			return r.id;
		},

		async criarAssinatura(a: AssinaturaParaCriar): Promise<AssinaturaCriada> {
			const r = (await chamar("/subscriptions", "POST", {
				customer: a.customerId,
				billingType: "CREDIT_CARD",
				cycle: "MONTHLY",
				/** O Asaas fala em reais; o resto do sistema, em centavos. */
				value: a.valorCents / 100,
				nextDueDate: proximoVencimento(a.diaDoVencimento).toISOString().slice(0, 10),
				description: a.descricao,
				externalReference: a.referenciaExterna,
			})) as { id?: string; nextDueDate?: string };

			if (!r.id) throw new BillingError("cliente_recusado", "O Asaas não devolveu a assinatura.");
			return {
				subscriptionId: r.id,
				proximaCobranca: new Date(`${r.nextDueDate ?? "1970-01-01"}T12:00:00Z`),
			};
		},

		async cancelarAssinatura(subscriptionId) {
			await chamar(`/subscriptions/${subscriptionId}`, "DELETE");
		},

		/**
		 * A assinatura é conferida **antes** de qualquer coisa.
		 *
		 * Corpo não verificado que vira consulta a `external_refs` é um oráculo
		 * de existência de clínica para quem souber o formato. Descartar sem
		 * consultar é a diferença.
		 */
		lerWebhook(corpo, cabecalhos): EventoDeCobranca | null {
			if (!assinaturaConfere(corpo, cabecalhos, opts.webhookSecret)) return null;

			let payload: {
				id?: string;
				event?: string;
				payment?: { subscription?: string; value?: number; description?: string };
				subscription?: { id?: string };
				dateCreated?: string;
			};
			try {
				payload = JSON.parse(corpo);
			} catch {
				return null;
			}

			const tipo = EVENTOS[payload.event ?? ""];
			if (!tipo) return null;

			const subscriptionId = payload.payment?.subscription ?? payload.subscription?.id;
			if (!subscriptionId || !payload.id) return null;

			return {
				eventId: payload.id,
				tipo,
				subscriptionId,
				valorCents: Math.round((payload.payment?.value ?? 0) * 100),
				quando: payload.dateCreated ? new Date(payload.dateCreated) : new Date(0),
				motivo: tipo === "cobranca_falhou" ? (payload.payment?.description ?? null) : null,
				bruto: payload,
			};
		},
	};
}

/**
 * HMAC de tempo constante.
 *
 * Comparação com `===` vaza o prefixo correto pelo tempo de resposta. É um
 * ataque chato de montar e barato de prevenir.
 */
function assinaturaConfere(
	corpo: string,
	cabecalhos: Record<string, string>,
	segredo: string,
): boolean {
	const recebida = cabecalhos["asaas-signature"] ?? cabecalhos["Asaas-Signature"];
	if (!recebida || segredo === "") return false;

	const esperada = createHmac("sha256", segredo).update(corpo, "utf8").digest("hex");
	const a = Buffer.from(recebida, "utf8");
	const b = Buffer.from(esperada, "utf8");
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}

/** O próximo dia `dia` do mês, sem cair num 31 que não existe. */
function proximoVencimento(dia: number, hoje = new Date()): Date {
	const alvo = Math.min(Math.max(dia, 1), 28);
	const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), alvo));
	if (d.getTime() <= hoje.getTime()) d.setUTCMonth(d.getUTCMonth() + 1);
	return d;
}
