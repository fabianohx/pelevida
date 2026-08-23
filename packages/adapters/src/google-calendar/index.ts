import {
	type BlocoExterno,
	CalendarError,
	type CalendarLink,
	type CalendarProvider,
	type EspelhoDeAtendimento,
} from "@pelevia/ports";

/**
 * `CalendarProvider` sobre a Google Calendar API v3.
 *
 * O transporte é injetado. Sem isso, testar idempotência, tradução de erro e
 * "nunca vira atendimento" exigiria credencial do Google no CI — que é como um
 * teste importante deixa de rodar.
 */

const BASE = "https://www.googleapis.com/calendar/v3";

export type Transporte = (
	url: string,
	init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoGoogle {
	transporte?: Transporte;
}

const transportePadrao: Transporte = async (url, init) => {
	const r = await fetch(url, init);
	return { status: r.status, json: () => r.json() as Promise<unknown> };
};

/**
 * Traduz o erro HTTP para o vocabulário do domínio.
 *
 * Revogação e expiração viram **estado**, não incidente: a pessoa pode
 * desconectar o calendário dela quando quiser, e a execução noturna não pode
 * quebrar por causa de uma escolha legítima.
 */
function traduzirErro(status: number, corpo: unknown): CalendarError {
	const motivoGoogle = String(
		(corpo as { error?: { errors?: Array<{ reason?: string }> } })?.error?.errors?.[0]?.reason ??
			"",
	);

	if (status === 401) return new CalendarError("token_expirado", "O acesso ao calendário expirou.");
	if (status === 403 && motivoGoogle === "rateLimitExceeded") {
		return new CalendarError("limite_de_taxa", "O Google pediu para diminuir o ritmo.");
	}
	if (status === 403) {
		return new CalendarError("acesso_revogado", "O acesso ao calendário foi revogado.");
	}
	if (status === 410) {
		// `syncToken` velho demais: o Google manda recomeçar do zero.
		return new CalendarError("sync_token_invalido", "A sincronização precisa recomeçar do início.");
	}
	if (status === 429) return new CalendarError("limite_de_taxa", "Limite de chamadas atingido.");
	return new CalendarError("indisponivel", `O Google respondeu ${status}.`);
}

export function googleCalendar(opts: OpcoesDoGoogle = {}): CalendarProvider {
	const enviar = opts.transporte ?? transportePadrao;

	async function chamar(
		link: CalendarLink,
		caminho: string,
		method: string,
		corpo?: unknown,
	): Promise<unknown> {
		const r = await enviar(`${BASE}${caminho}`, {
			method,
			headers: {
				// O token nunca é logado. `redigir` existe em `@pelevia/core`
				// justamente para o dia em que alguém for depurar isto.
				authorization: `Bearer ${link.accessToken}`,
				"content-type": "application/json",
			},
			...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
		});

		if (r.status === 204) return {};
		const json = await r.json().catch(() => ({}));
		if (r.status >= 400) throw traduzirErro(r.status, json);
		return json;
	}

	const cal = (link: CalendarLink) => encodeURIComponent(link.externalCalendarId);

	return {
		provider: "google",

		async upsert(link, espelho: EspelhoDeAtendimento) {
			const corpo = {
				summary: espelho.titulo,
				start: { dateTime: espelho.startsAt.toISOString() },
				end: { dateTime: espelho.endsAt.toISOString() },
				/**
				 * Marcado como vindo de fora, para o próprio profissional saber o
				 * que não deve editar no Google — a regra é que o Pelevia vence.
				 */
				source: { title: "Pelevia" },
			};

			/**
			 * Com id, é `PUT` no mesmo evento. Sem id, é `POST`.
			 *
			 * É o que garante "rodar de novo não cria duplicata": a decisão vem do
			 * `external_event_id` guardado, não de procurar um evento parecido no
			 * Google — busca por semelhança acha o errado no dia em que dois
			 * atendimentos têm o mesmo horário.
			 */
			const r = espelho.externalEventId
				? await chamar(
						link,
						`/calendars/${cal(link)}/events/${encodeURIComponent(espelho.externalEventId)}`,
						"PUT",
						corpo,
					)
				: await chamar(link, `/calendars/${cal(link)}/events`, "POST", corpo);

			const id = (r as { id?: string }).id;
			if (!id) throw new CalendarError("indisponivel", "O Google não devolveu o id do evento.");
			return { externalEventId: id };
		},

		async remove(link, externalEventId) {
			try {
				await chamar(
					link,
					`/calendars/${cal(link)}/events/${encodeURIComponent(externalEventId)}`,
					"DELETE",
				);
			} catch (e) {
				// Apagar o que já não existe é sucesso. O estado desejado é
				// "não existe", e ele foi alcançado.
				if (e instanceof CalendarError && e.motivo === "indisponivel" && /404/.test(e.message)) {
					return;
				}
				throw e;
			}
		},

		async pullBlocks(link) {
			const params = new URLSearchParams({ singleEvents: "true", maxResults: "250" });
			if (link.syncToken) params.set("syncToken", link.syncToken);
			else params.set("timeMin", new Date().toISOString());

			const r = (await chamar(link, `/calendars/${cal(link)}/events?${params}`, "GET")) as {
				items?: Array<{
					id?: string;
					status?: string;
					summary?: string;
					start?: { dateTime?: string; date?: string };
					end?: { dateTime?: string; date?: string };
				}>;
				nextSyncToken?: string;
			};

			/**
			 * **Só bloqueio sai daqui.** Não há caminho neste método que produza
			 * cliente, atendimento ou serviço — nem por inferência do título, nem
			 * dos convidados. Um evento chamado "Maria 14h" continua sendo um
			 * bloqueio de horário.
			 */
			const blocos: BlocoExterno[] = (r.items ?? [])
				.filter((i) => i.id)
				.map((i) => ({
					externalEventId: i.id as string,
					startsAt: new Date(i.start?.dateTime ?? `${i.start?.date}T00:00:00Z`),
					endsAt: new Date(i.end?.dateTime ?? `${i.end?.date}T00:00:00Z`),
					titulo: i.summary ?? null,
					cancelado: i.status === "cancelled",
				}))
				.filter((b) => !Number.isNaN(b.startsAt.getTime()));

			return { blocos, syncToken: r.nextSyncToken ?? link.syncToken ?? "" };
		},

		async watch(link) {
			const r = (await chamar(link, `/calendars/${cal(link)}/events/watch`, "POST", {
				id: crypto.randomUUID(),
				type: "web_hook",
				address: process.env.GOOGLE_WEBHOOK_URL,
			})) as { id?: string; expiration?: string };

			/**
			 * O canal dura no máximo 7 dias. A data devolvida é o que a Task 14d
			 * usa para renovar antes — e para cair em polling se a renovação
			 * falhar, em vez de ficar em silêncio achando que está sincronizado.
			 */
			const expiraEm = r.expiration
				? new Date(Number(r.expiration))
				: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000);

			return { channelId: r.id ?? "", expiresAt: expiraEm };
		},
	};
}
