import { createHmac } from "node:crypto";
import { ChannelError, type MensagemParaEnviar } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import { type Transporte, whatsappCloud } from "./index";

const SEGREDO = "app-secret-de-teste";

function canal(resposta: {
	status: number;
	corpo?: unknown;
	registro?: Array<{ url: string; body: unknown }>;
}) {
	const transporte: Transporte = async (url, init) => {
		resposta.registro?.push({ url, body: JSON.parse(init.body ?? "{}") });
		return { status: resposta.status, json: async () => resposta.corpo ?? {} };
	};
	return whatsappCloud({
		phoneNumberId: "555",
		accessToken: "tok",
		appSecret: SEGREDO,
		baseUrl: "https://exemplo.invalido/v21.0",
		transporte,
	});
}

const mensagem: MensagemParaEnviar = {
	para: "+5562999990000",
	corpo: "Oi, Marina.",
	template: null,
	referencia: "ref-1",
};

function assinar(corpo: string): Record<string, string> {
	return {
		"x-hub-signature-256": `sha256=${createHmac("sha256", SEGREDO).update(corpo).digest("hex")}`,
	};
}

describe("envio", () => {
	it("manda texto livre e devolve o id da Meta", async () => {
		const registro: Array<{ url: string; body: unknown }> = [];
		const c = canal({ status: 200, corpo: { messages: [{ id: "wamid.abc" }] }, registro });

		const r = await c.enviar(mensagem);

		expect(r.providerId).toBe("wamid.abc");
		expect(r.referencia).toBe("ref-1");
		expect(registro[0]?.url).toBe("https://exemplo.invalido/v21.0/555/messages");
		expect(registro[0]?.body).toMatchObject({ type: "text", text: { body: "Oi, Marina." } });
	});

	it("manda template com os parâmetros na ordem", async () => {
		const registro: Array<{ url: string; body: unknown }> = [];
		const c = canal({ status: 200, corpo: { messages: [{ id: "x" }] }, registro });

		await c.enviar({
			...mensagem,
			template: { nome: "retorno_ciclo", parametros: ["Marina", "botox"] },
		});

		expect(registro[0]?.body).toMatchObject({
			type: "template",
			template: {
				name: "retorno_ciclo",
				components: [
					{
						type: "body",
						parameters: [
							{ type: "text", text: "Marina" },
							{ type: "text", text: "botox" },
						],
					},
				],
			},
		});
	});

	/**
	 * A distinção que mais importa: os dois erros parecem o mesmo e pedem ações
	 * opostas. "Fora da janela" espera a cliente escrever; "template não
	 * aprovado" é trabalho nosso, hoje.
	 */
	it("separa fora-da-janela de template-não-aprovado", async () => {
		const janela = canal({
			status: 400,
			corpo: { error: { code: 131047, message: "Re-engagement message outside 24 hour window" } },
		});
		await expect(janela.enviar(mensagem)).rejects.toMatchObject({ motivo: "fora_da_janela" });

		const template = canal({
			status: 400,
			corpo: { error: { code: 132000, message: "Template name does not exist" } },
		});
		await expect(template.enviar(mensagem)).rejects.toMatchObject({
			motivo: "template_nao_aprovado",
		});
	});

	it("marca 429 e 5xx como temporário, e 401 como canal suspenso", async () => {
		for (const status of [429, 500, 503]) {
			const c = canal({ status });
			const erro = await c.enviar(mensagem).catch((e) => e as ChannelError);
			expect(erro).toBeInstanceOf(ChannelError);
			expect((erro as ChannelError).temporario).toBe(true);
		}

		const semToken = canal({ status: 401 });
		const erro = await semToken.enviar(mensagem).catch((e) => e as ChannelError);
		expect((erro as ChannelError).motivo).toBe("canal_suspenso");
		expect((erro as ChannelError).temporario).toBe(false);
	});
});

describe("webhook", () => {
	const corpo = JSON.stringify({
		entry: [
			{
				changes: [
					{
						value: {
							statuses: [
								{ id: "wamid.1", status: "delivered", timestamp: "1755820800" },
								{ id: "wamid.2", status: "read", timestamp: "1755820900" },
								{
									id: "wamid.3",
									status: "failed",
									timestamp: "1755821000",
									errors: [{ title: "Número inválido" }],
								},
							],
							messages: [
								{
									from: "5562999990000",
									timestamp: "1755821100",
									text: { body: "PARE" },
									context: { id: "wamid.1" },
								},
							],
						},
					},
				],
			},
		],
	});

	/**
	 * A verificação vem antes de qualquer leitura. Sem ela, o endpoint aceita
	 * qualquer corpo que alguém poste — inclusive um "replied" forjado, que faz
	 * o motor tratar silêncio como resposta.
	 */
	it("recusa corpo sem assinatura válida", () => {
		const c = canal({ status: 200 });
		expect(c.lerWebhook(corpo, {})).toBeNull();
		expect(c.lerWebhook(corpo, { "x-hub-signature-256": "sha256=00" })).toBeNull();
		expect(c.lerWebhook(corpo, assinar(`${corpo} `))).toBeNull();
	});

	/** A Meta manda vários eventos por corpo. Ler só o primeiro perde entrega. */
	it("devolve todos os eventos do corpo", () => {
		const c = canal({ status: 200 });
		const eventos = c.lerWebhook(corpo, assinar(corpo));

		expect(eventos).toHaveLength(4);
		expect(eventos?.map((e) => e.tipo)).toEqual(["delivered", "read", "failed", "replied"]);
	});

	/** O epoch da Meta vem em **segundos**. Tratar como ms joga tudo para 1970. */
	it("lê o timestamp em segundos", () => {
		const c = canal({ status: 200 });
		const eventos = c.lerWebhook(corpo, assinar(corpo));
		expect(eventos?.[0]?.quando.getUTCFullYear()).toBe(2025);
	});

	it("não quebra com corpo que não é JSON", () => {
		const c = canal({ status: 200 });
		expect(c.lerWebhook("nada disso", assinar("nada disso"))).toBeNull();
	});
});
