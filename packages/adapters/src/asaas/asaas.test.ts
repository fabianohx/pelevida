import { createHmac } from "node:crypto";
import { BillingError } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import { asaas, type Transporte } from "./index";

const SEGREDO = "segredo-de-teste";

function comResposta(status: number, corpo: unknown, registro: unknown[] = []): Transporte {
	return async (url, init) => {
		registro.push({ url, method: init.method, body: init.body });
		return { status, json: async () => corpo };
	};
}

const cliente = (t: Transporte) => asaas({ apiKey: "k", webhookSecret: SEGREDO, transporte: t });

function assinar(corpo: string): Record<string, string> {
	return {
		"asaas-signature": createHmac("sha256", SEGREDO).update(corpo, "utf8").digest("hex"),
	};
}

describe("criar assinatura", () => {
	it("manda o valor em reais, porque é o que o Asaas fala", async () => {
		/** O resto do sistema é em centavos; a conversão mora só aqui. */
		const chamadas: unknown[] = [];
		const a = cliente(comResposta(200, { id: "sub_1", nextDueDate: "2026-10-05" }, chamadas));

		await a.criarAssinatura({
			customerId: "cus_1",
			valorCents: 30000,
			diaDoVencimento: 5,
			descricao: "Plano Essencial",
			referenciaExterna: "mem-1",
		});

		const corpo = JSON.parse((chamadas[0] as { body: string }).body);
		expect(corpo.value).toBe(300);
		expect(corpo.externalReference).toBe("mem-1");
	});

	it("dia 31 vira 28, porque fevereiro existe", async () => {
		const chamadas: unknown[] = [];
		const a = cliente(comResposta(200, { id: "sub_1", nextDueDate: "2026-10-28" }, chamadas));
		await a.criarAssinatura({
			customerId: "cus_1",
			valorCents: 100,
			diaDoVencimento: 31,
			descricao: "x",
			referenciaExterna: "m",
		});
		const corpo = JSON.parse((chamadas[0] as { body: string }).body);
		expect(corpo.nextDueDate.slice(-2)).toBe("28");
	});

	it("chave recusada vira erro de configuração, não de cliente", async () => {
		/** A clínica precisa saber que é a integração, não o cartão da cliente. */
		const a = cliente(comResposta(401, {}));
		await expect(
			a.criarAssinatura({
				customerId: "c",
				valorCents: 1,
				diaDoVencimento: 1,
				descricao: "x",
				referenciaExterna: "m",
			}),
		).rejects.toMatchObject({ motivo: "configuracao_invalida" });
	});

	it("gateway fora do ar é falha temporária, não recusa", async () => {
		const a = cliente(comResposta(503, {}));
		await expect(a.criarCliente({ nome: "Ana", cpf: null, email: null })).rejects.toMatchObject({
			motivo: "gateway_indisponivel",
		});
	});

	it("recusa traz a frase do Asaas, que já vem em português", async () => {
		const a = cliente(comResposta(400, { errors: [{ description: "CPF inválido" }] }));
		await expect(a.criarCliente({ nome: "Ana", cpf: "1", email: null })).rejects.toThrow(
			/CPF inválido/,
		);
	});

	it("resposta sem id não passa por boa", async () => {
		const a = cliente(comResposta(200, {}));
		await expect(a.criarCliente({ nome: "Ana", cpf: null, email: null })).rejects.toBeInstanceOf(
			BillingError,
		);
	});
});

describe("o webhook", () => {
	const pago = JSON.stringify({
		id: "evt_1",
		event: "PAYMENT_CONFIRMED",
		dateCreated: "2026-09-05T10:00:00Z",
		payment: { subscription: "sub_1", value: 300 },
	});

	it("assinatura válida vira evento traduzido", () => {
		const a = cliente(comResposta(200, {}));
		const e = a.lerWebhook(pago, assinar(pago));
		expect(e).toMatchObject({
			eventId: "evt_1",
			tipo: "cobranca_confirmada",
			subscriptionId: "sub_1",
			valorCents: 30000,
		});
	});

	it("sem assinatura, devolve nulo em vez de processar", () => {
		/**
		 * Corpo não verificado que vira consulta a `external_refs` é um oráculo
		 * de existência de clínica para quem souber o formato.
		 */
		const a = cliente(comResposta(200, {}));
		expect(a.lerWebhook(pago, {})).toBeNull();
	});

	it("assinatura errada devolve nulo", () => {
		const a = cliente(comResposta(200, {}));
		expect(a.lerWebhook(pago, { "asaas-signature": "a".repeat(64) })).toBeNull();
	});

	it("corpo adulterado invalida a assinatura", () => {
		const a = cliente(comResposta(200, {}));
		const cabecalhos = assinar(pago);
		const adulterado = pago.replace('"value":300', '"value":30000');
		expect(a.lerWebhook(adulterado, cabecalhos)).toBeNull();
	});

	it("JSON quebrado não derruba o handler", () => {
		const a = cliente(comResposta(200, {}));
		const corpo = "{ isto não é json";
		expect(a.lerWebhook(corpo, assinar(corpo))).toBeNull();
	});

	it("evento que não conhecemos é ignorado, não adivinhado", () => {
		/** O Asaas manda dezenas de tipos; reagir a um que não se entende é agir por acidente. */
		const corpo = JSON.stringify({
			id: "evt_9",
			event: "PAYMENT_AWAITING_RISK_ANALYSIS",
			payment: { subscription: "sub_1" },
		});
		const a = cliente(comResposta(200, {}));
		expect(a.lerWebhook(corpo, assinar(corpo))).toBeNull();
	});

	it("cobrança vencida é falha, com o motivo junto", () => {
		const corpo = JSON.stringify({
			id: "evt_2",
			event: "PAYMENT_OVERDUE",
			payment: { subscription: "sub_1", value: 300, description: "Cartão recusado" },
		});
		const a = cliente(comResposta(200, {}));
		const e = a.lerWebhook(corpo, assinar(corpo));
		expect(e?.tipo).toBe("cobranca_falhou");
		expect(e?.motivo).toBe("Cartão recusado");
	});

	it("cancelamento vem pelo objeto da assinatura, não do pagamento", () => {
		const corpo = JSON.stringify({
			id: "evt_3",
			event: "SUBSCRIPTION_DELETED",
			subscription: { id: "sub_1" },
		});
		const a = cliente(comResposta(200, {}));
		expect(a.lerWebhook(corpo, assinar(corpo))?.tipo).toBe("assinatura_cancelada");
	});

	it("evento sem id não passa: não haveria chave de idempotência", () => {
		/** O Asaas reentrega. Sem id, reentrega vira crédito concedido duas vezes. */
		const corpo = JSON.stringify({
			event: "PAYMENT_CONFIRMED",
			payment: { subscription: "sub_1", value: 300 },
		});
		const a = cliente(comResposta(200, {}));
		expect(a.lerWebhook(corpo, assinar(corpo))).toBeNull();
	});

	it("segredo vazio recusa tudo, em vez de aceitar tudo", () => {
		const a = asaas({ apiKey: "k", webhookSecret: "", transporte: comResposta(200, {}) });
		expect(a.lerWebhook(pago, assinar(pago))).toBeNull();
	});
});
