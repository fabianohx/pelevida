import { CalendarError, type CalendarLink, ESCOPO_GOOGLE } from "@pelevia/ports";
import { describe, expect, it, vi } from "vitest";
import { googleCalendar, type Transporte } from "./index";

const link: CalendarLink = {
	id: "l1",
	professionalId: "p1",
	externalCalendarId: "ludmilla@clinica.com.br",
	accessToken: "ya29.token-que-nao-pode-vazar",
	syncToken: null,
};

const espelho = {
	appointmentId: "a1",
	startsAt: new Date("2026-09-01T17:00:00Z"),
	endsAt: new Date("2026-09-01T18:00:00Z"),
	titulo: "Pelevia · Maria",
	externalEventId: null as string | null,
};

interface Chamada {
	url: string;
	method: string;
	headers: Record<string, string>;
	body?: string;
}

function transporteFalso(respostas: Array<{ status: number; corpo: unknown }>) {
	const chamadas: Chamada[] = [];
	let i = 0;
	const transporte: Transporte = async (url, init) => {
		chamadas.push({ url, method: init.method, headers: init.headers, body: init.body });
		const r = respostas[Math.min(i++, respostas.length - 1)] ?? { status: 200, corpo: {} };
		return { status: r.status, json: async () => r.corpo };
	};
	return { transporte, chamadas };
}

describe("criar, mover e cancelar produzem uma operação cada", () => {
	it("sem id: um POST, e nenhuma busca antes", async () => {
		/**
		 * Procurar um evento parecido antes de criar acharia o errado no dia em
		 * que dois atendimentos têm o mesmo horário. A decisão vem do
		 * `external_event_id` guardado, e de mais nada.
		 */
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { id: "evt-1" } }]);
		const r = await googleCalendar({ transporte }).upsert(link, espelho);

		expect(r.externalEventId).toBe("evt-1");
		expect(chamadas).toHaveLength(1);
		expect(chamadas[0]?.method).toBe("POST");
		expect(chamadas[0]?.url).toMatch(/\/events$/);
	});

	it("com id: um PUT no mesmo evento, nunca um segundo POST", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { id: "evt-1" } }]);
		await googleCalendar({ transporte }).upsert(link, { ...espelho, externalEventId: "evt-1" });

		expect(chamadas).toHaveLength(1);
		expect(chamadas[0]?.method).toBe("PUT");
		expect(chamadas[0]?.url).toMatch(/\/events\/evt-1$/);
	});

	it("cancelar: um DELETE", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 204, corpo: {} }]);
		await googleCalendar({ transporte }).remove(link, "evt-1");

		expect(chamadas).toHaveLength(1);
		expect(chamadas[0]?.method).toBe("DELETE");
	});

	it("rodar o upsert duas vezes com o mesmo id não cria um segundo evento", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { id: "evt-1" } }]);
		const g = googleCalendar({ transporte });
		await g.upsert(link, { ...espelho, externalEventId: "evt-1" });
		await g.upsert(link, { ...espelho, externalEventId: "evt-1" });

		expect(chamadas.every((c) => c.method === "PUT")).toBe(true);
		expect(chamadas.filter((c) => c.method === "POST")).toHaveLength(0);
	});

	it("apagar o que já não existe é sucesso", async () => {
		// O estado desejado é "não existe", e ele foi alcançado.
		const { transporte } = transporteFalso([{ status: 404, corpo: {} }]);
		await expect(
			googleCalendar({ transporte }).remove(link, "evt-sumido"),
		).resolves.toBeUndefined();
	});
});

describe("o que sai daqui", () => {
	it("o corpo não leva procedimento, valor nem observação", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { id: "e" } }]);
		await googleCalendar({ transporte }).upsert(link, espelho);

		const body = chamadas[0]?.body ?? "";
		expect(body).toContain("Pelevia · Maria");
		expect(body).not.toMatch(/botox|toxina|preenchimento|R\$|prontuário|cpf/i);
	});

	it("o token vai no header e não na URL", async () => {
		// URL entra em log de proxy, histórico e relatório de erro.
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { id: "e" } }]);
		await googleCalendar({ transporte }).upsert(link, espelho);

		expect(chamadas[0]?.headers.authorization).toContain(link.accessToken);
		expect(chamadas[0]?.url).not.toContain(link.accessToken);
	});
});

describe("o escopo pedido", () => {
	it("é `calendar.events`, não leitura da conta inteira", () => {
		/**
		 * `calendar.readonly` e `calendar` dariam acesso a tudo que a pessoa tem,
		 * incluindo calendários que não têm nada a ver com a clínica.
		 */
		expect(ESCOPO_GOOGLE).toBe("https://www.googleapis.com/auth/calendar.events");
		expect(ESCOPO_GOOGLE).not.toMatch(/readonly|calendar$/);
	});
});

describe("erro do Google vira vocabulário do domínio", () => {
	it.each([
		[401, {}, "token_expirado", true],
		[403, {}, "acesso_revogado", true],
		[410, {}, "sync_token_invalido", false],
		[429, {}, "limite_de_taxa", false],
		[500, {}, "indisponivel", false],
	])("%s vira %s (estado normal: %s)", async (status, corpo, motivo, ehNormal) => {
		const { transporte } = transporteFalso([{ status: status as number, corpo }]);
		const erro = await googleCalendar({ transporte })
			.upsert(link, espelho)
			.catch((e) => e as CalendarError);

		expect(erro).toBeInstanceOf(CalendarError);
		expect((erro as CalendarError).motivo).toBe(motivo);
		expect((erro as CalendarError).ehEstadoNormal).toBe(ehNormal);
	});

	it("revogação é estado, não incidente", () => {
		/**
		 * A pessoa pode desconectar o calendário dela quando quiser, e isso é um
		 * direito. Tratar como erro faria a execução noturna quebrar por causa de
		 * uma escolha legítima.
		 */
		expect(new CalendarError("acesso_revogado", "x").ehEstadoNormal).toBe(true);
		expect(new CalendarError("indisponivel", "x").ehEstadoNormal).toBe(false);
	});

	it("limite de taxa com 403 não é confundido com revogação", async () => {
		const { transporte } = transporteFalso([
			{ status: 403, corpo: { error: { errors: [{ reason: "rateLimitExceeded" }] } } },
		]);
		const erro = await googleCalendar({ transporte })
			.upsert(link, espelho)
			.catch((e) => e as CalendarError);
		expect((erro as CalendarError).motivo).toBe("limite_de_taxa");
	});

	it("a mensagem de erro não carrega o token", async () => {
		const { transporte } = transporteFalso([{ status: 500, corpo: {} }]);
		const erro = await googleCalendar({ transporte })
			.upsert(link, espelho)
			.catch((e) => e as Error);
		expect(String(erro)).not.toContain(link.accessToken);
	});
});

describe("o que entra é só bloqueio", () => {
	it("evento do Google vira bloco, e nada mais", async () => {
		/**
		 * Não há caminho neste método que produza cliente, atendimento ou
		 * serviço — nem por inferência do título, nem dos convidados. "Maria 14h"
		 * continua sendo um bloqueio de horário.
		 */
		const { transporte } = transporteFalso([
			{
				status: 200,
				corpo: {
					items: [
						{
							id: "g1",
							summary: "Maria 14h",
							start: { dateTime: "2026-09-01T17:00:00Z" },
							end: { dateTime: "2026-09-01T18:00:00Z" },
							attendees: [{ email: "maria@exemplo.com" }],
						},
					],
					nextSyncToken: "tok-2",
				},
			},
		]);
		const r = await googleCalendar({ transporte }).pullBlocks(link);

		expect(r.blocos).toHaveLength(1);
		expect(Object.keys(r.blocos[0] as object).sort()).toEqual([
			"cancelado",
			"endsAt",
			"externalEventId",
			"startsAt",
			"titulo",
		]);
		expect(JSON.stringify(r.blocos)).not.toMatch(/clientId|client_id|serviceId|attendee/i);
		expect(r.syncToken).toBe("tok-2");
	});

	it("evento apagado no Google vem marcado como cancelado", async () => {
		const { transporte } = transporteFalso([
			{
				status: 200,
				corpo: {
					items: [
						{
							id: "g1",
							status: "cancelled",
							start: { dateTime: "2026-09-01T17:00:00Z" },
							end: { dateTime: "2026-09-01T18:00:00Z" },
						},
					],
				},
			},
		]);
		expect((await googleCalendar({ transporte }).pullBlocks(link)).blocos[0]?.cancelado).toBe(true);
	});

	it("evento sem data utilizável é descartado, não vira bloco às 00:00", async () => {
		const { transporte } = transporteFalso([
			{ status: 200, corpo: { items: [{ id: "g1" }, { id: "g2", start: {}, end: {} }] } },
		]);
		expect((await googleCalendar({ transporte }).pullBlocks(link)).blocos).toEqual([]);
	});

	it("com syncToken, a chamada é incremental", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { items: [] } }]);
		await googleCalendar({ transporte }).pullBlocks({ ...link, syncToken: "tok-1" });
		expect(chamadas[0]?.url).toContain("syncToken=tok-1");
	});

	it("sem syncToken, não puxa o passado inteiro", async () => {
		const { transporte, chamadas } = transporteFalso([{ status: 200, corpo: { items: [] } }]);
		await googleCalendar({ transporte }).pullBlocks(link);
		expect(chamadas[0]?.url).toContain("timeMin=");
		expect(chamadas[0]?.url).not.toContain("syncToken");
	});
});

describe("canal de push", () => {
	it("a data de expiração vem do Google quando ele manda", async () => {
		const daquiA3Dias = Date.now() + 3 * 24 * 60 * 60 * 1000;
		const { transporte } = transporteFalso([
			{ status: 200, corpo: { id: "ch-1", expiration: String(daquiA3Dias) } },
		]);
		const r = await googleCalendar({ transporte }).watch(link);
		expect(r.channelId).toBe("ch-1");
		expect(r.expiresAt.getTime()).toBe(daquiA3Dias);
	});

	it("sem data, assume menos de 7 dias — que é o teto do Google", async () => {
		// Assumir o teto exato faria a renovação chegar sempre atrasada.
		vi.useFakeTimers();
		const { transporte } = transporteFalso([{ status: 200, corpo: { id: "ch-1" } }]);
		const r = await googleCalendar({ transporte }).watch(link);
		const dias = (r.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
		expect(dias).toBeLessThan(7);
		vi.useRealTimers();
	});
});
