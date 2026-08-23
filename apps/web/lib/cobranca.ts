import { asaas } from "@pelevia/adapters";
import type { BillingProvider } from "@pelevia/ports";

/**
 * O gateway de cobrança.
 *
 * Uma instância, criada na primeira chamada. As chaves vêm do ambiente e nunca
 * de coluna de banco — o `secret_ref` do catálogo aponta para o cofre, e a
 * chave em si não circula pelo Postgres.
 */
let instancia: BillingProvider | null = null;

export function cobranca(): BillingProvider {
	if (!instancia) {
		instancia = asaas({
			apiKey: exigir("ASAAS_API_KEY"),
			webhookSecret: exigir("ASAAS_WEBHOOK_SECRET"),
			baseUrl: process.env.ASAAS_BASE_URL,
		});
	}
	return instancia;
}

/**
 * Falta de segredo é erro na subida, não `undefined` correndo solto.
 *
 * Sem o segredo do webhook, `lerWebhook` recusaria tudo em silêncio e a
 * clínica descobriria pela mensalidade que parou de renovar.
 */
function exigir(nome: string): string {
	const v = process.env[nome];
	if (!v) throw new Error(`${nome} não está definida. A cobrança não sobe sem ela.`);
	return v;
}
