import { createHmac, timingSafeEqual } from "node:crypto";
import type {
	EventoDeEntrega,
	MensagemEnviada,
	MensagemParaEnviar,
	MessagingChannel,
} from "@pelevia/ports";
import { ChannelError } from "@pelevia/ports";

/**
 * WhatsApp pela API oficial da Meta (Cloud API).
 *
 * O canal caro e seguro. Não é banido por volume, exige template aprovado fora
 * da janela de 24h, e cobra por conversa — com preço diferente para utilitária
 * e para marketing, que é por isso que a categoria importa tanto.
 */

export type Transporte = (
	url: string,
	init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoCloud {
	phoneNumberId: string;
	accessToken: string;
	/** O `app secret` da Meta, para conferir a assinatura do webhook. */
	appSecret: string;
	baseUrl?: string;
	transporte?: Transporte;
}

const PRODUCAO = "https://graph.facebook.com/v21.0";

export function whatsappCloud(opts: OpcoesDoCloud): MessagingChannel {
	const base = opts.baseUrl ?? PRODUCAO;
	const http: Transporte =
		opts.transporte ??
		(async (url, init) => {
			const r = await fetch(url, init);
			return { status: r.status, json: () => r.json() };
		});

	return {
		especie: "whatsapp_cloud",

		async enviar(m: MensagemParaEnviar): Promise<MensagemEnviada> {
			const corpo = m.template
				? {
						messaging_product: "whatsapp",
						to: m.para,
						type: "template",
						template: {
							name: m.template.nome,
							language: { code: "pt_BR" },
							components: [
								{
									type: "body",
									parameters: m.template.parametros.map((p) => ({ type: "text", text: p })),
								},
							],
						},
					}
				: {
						messaging_product: "whatsapp",
						to: m.para,
						type: "text",
						text: { body: m.corpo },
					};

			const r = await http(`${base}/${opts.phoneNumberId}/messages`, {
				method: "POST",
				headers: {
					authorization: `Bearer ${opts.accessToken}`,
					"content-type": "application/json",
				},
				body: JSON.stringify(corpo),
			});

			if (r.status >= 500 || r.status === 429) {
				throw new ChannelError("provedor_indisponivel", "A Meta está indisponível.", true);
			}
			if (r.status === 401 || r.status === 403) {
				throw new ChannelError("canal_suspenso", "O token da Meta não foi aceito.");
			}
			if (r.status >= 400) {
				throw traduzirErro(await lerErro(r));
			}

			const dados = (await r.json()) as { messages?: Array<{ id?: string }> };
			return {
				referencia: m.referencia,
				providerId: dados.messages?.[0]?.id ?? null,
				enviadaEm: new Date(),
			};
		},

		/**
		 * O webhook da Meta traz **vários eventos por corpo**, e por isso a porta
		 * devolve uma lista. Tratar só o primeiro perderia entregas em silêncio,
		 * que é o modo de falha mais chato de diagnosticar num canal.
		 */
		lerWebhook(corpo, cabecalhos): EventoDeEntrega[] | null {
			if (!assinaturaConfere(corpo, cabecalhos, opts.appSecret)) return null;

			let payload: {
				entry?: Array<{
					changes?: Array<{
						value?: {
							metadata?: { phone_number_id?: string };
							statuses?: Array<{
								id?: string;
								status?: string;
								timestamp?: string;
								errors?: Array<{ title?: string }>;
							}>;
							messages?: Array<{
								from?: string;
								timestamp?: string;
								text?: { body?: string };
								context?: { id?: string };
							}>;
						};
					}>;
				}>;
			};
			try {
				payload = JSON.parse(corpo);
			} catch {
				return null;
			}

			const eventos: EventoDeEntrega[] = [];

			for (const entry of payload.entry ?? []) {
				for (const change of entry.changes ?? []) {
					/**
					 * O número que recebeu, direto do corpo — **não** o configurado
					 * neste adaptador. O endpoint é um só para todas as clínicas, e o
					 * adaptador que valida a assinatura não é necessariamente o da
					 * clínica de quem é a mensagem.
					 */
					const destino = change.value?.metadata?.phone_number_id ?? opts.phoneNumberId;

					for (const s of change.value?.statuses ?? []) {
						const quando = instante(s.timestamp);
						if (!s.id) continue;
						if (s.status === "delivered") {
							eventos.push({ destino, tipo: "delivered", referencia: s.id, quando });
						} else if (s.status === "read") {
							eventos.push({ destino, tipo: "read", referencia: s.id, quando });
						} else if (s.status === "failed") {
							eventos.push({
								destino,
								tipo: "failed",
								referencia: s.id,
								quando,
								motivo: s.errors?.[0]?.title ?? "A Meta recusou a mensagem.",
							});
						}
					}

					for (const msg of change.value?.messages ?? []) {
						if (!msg.from) continue;
						eventos.push({
							destino,
							tipo: "replied",
							/**
							 * A resposta aponta para a mensagem original quando há
							 * contexto; sem ele, o telefone é a única âncora — e é o que
							 * liga a resposta à cliente.
							 */
							referencia: msg.context?.id ?? msg.from,
							quando: instante(msg.timestamp),
							texto: msg.text?.body ?? "",
							de: msg.from,
						});
					}
				}
			}

			return eventos;
		},
	};
}

async function lerErro(r: {
	json: () => Promise<unknown>;
}): Promise<{ code: number; msg: string }> {
	try {
		const c = (await r.json()) as { error?: { code?: number; message?: string } };
		return { code: c.error?.code ?? 0, msg: c.error?.message ?? "Mensagem recusada." };
	} catch {
		return { code: 0, msg: "Mensagem recusada." };
	}
}

/**
 * Os erros da Meta que a clínica precisa distinguir.
 *
 * "Fora da janela" e "template não aprovado" parecem o mesmo erro e pedem ações
 * opostas: um espera a cliente escrever, o outro é trabalho nosso.
 */
function traduzirErro(e: { code: number; msg: string }): ChannelError {
	if (/re-?engagement|24 hour|outside.*window/i.test(e.msg)) {
		return new ChannelError(
			"fora_da_janela",
			"Passaram-se mais de 24h desde a última mensagem da cliente. Só template aprovado.",
		);
	}
	if (/template/i.test(e.msg)) {
		return new ChannelError("template_nao_aprovado", e.msg);
	}
	if (/invalid.*(phone|recipient)|not.*whatsapp/i.test(e.msg)) {
		return new ChannelError("numero_invalido", "Esse número não tem WhatsApp.");
	}
	return new ChannelError("provedor_indisponivel", e.msg, true);
}

function instante(ts?: string): Date {
	/** A Meta manda epoch em **segundos**; tratar como ms dá 1970. */
	const n = Number(ts);
	return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date(0);
}

/**
 * `X-Hub-Signature-256`, no formato `sha256=<hex>`.
 *
 * Conferida antes de qualquer coisa, como nos outros webhooks e pelo mesmo
 * motivo: corpo não verificado que vira consulta é um oráculo.
 */
function assinaturaConfere(
	corpo: string,
	cabecalhos: Record<string, string>,
	segredo: string,
): boolean {
	const bruta = cabecalhos["x-hub-signature-256"] ?? cabecalhos["X-Hub-Signature-256"];
	if (!bruta || segredo === "") return false;

	const recebida = bruta.replace(/^sha256=/, "");
	const esperada = createHmac("sha256", segredo).update(corpo, "utf8").digest("hex");
	const a = Buffer.from(recebida, "utf8");
	const b = Buffer.from(esperada, "utf8");
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}
