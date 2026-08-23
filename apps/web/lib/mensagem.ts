import { whatsappCloud } from "@pelevia/adapters";
import type { MessagingChannel } from "@pelevia/ports";

/**
 * O canal oficial da Meta, do lado do app.
 *
 * O `app secret` é **da nossa aplicação na Meta**, não da clínica: um app serve
 * todas elas, e o webhook chega num endpoint só. É por isso que a assinatura é
 * conferida com um segredo global e a clínica só é descoberta depois, pelo
 * `phone_number_id` que vem no corpo.
 *
 * O canal por QR **não aparece aqui de propósito**. Ele roda em processo
 * separado (`tools/qr-worker`), e uma biblioteca não oficial que reimplementa
 * um protocolo fechado não pode derrubar o app junto quando cair. Uma regra de
 * CI recusa o import.
 */
let instancia: MessagingChannel | null = null;

export function canalOficial(): MessagingChannel {
	if (!instancia) {
		instancia = whatsappCloud({
			phoneNumberId: exigir("META_PHONE_NUMBER_ID"),
			accessToken: exigir("META_ACCESS_TOKEN"),
			appSecret: exigir("META_APP_SECRET"),
			baseUrl: process.env.META_BASE_URL,
		});
	}
	return instancia;
}

/**
 * Falta de segredo é erro na subida.
 *
 * Sem o `app secret`, `lerWebhook` recusaria tudo em silêncio: entrega, leitura
 * e resposta parariam de chegar, e ninguém liga isso a uma variável de
 * ambiente faltando.
 */
function exigir(nome: string): string {
	const v = process.env[nome];
	if (!v) throw new Error(`${nome} não definida.`);
	return v;
}
