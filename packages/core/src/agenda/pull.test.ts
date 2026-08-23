import {
	type BlocoExterno,
	CalendarError,
	type CalendarLink,
	type CalendarProvider,
} from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import {
	FOLGA_DE_RENOVACAO_MS,
	modoDeSincronizacao,
	type PortasDoPull,
	puxarBloqueios,
	type StatusDoVinculo,
} from "./pull";

const AGORA = new Date("2026-08-22T12:00:00Z");

const link: CalendarLink = {
	id: "l1",
	professionalId: "p1",
	externalCalendarId: "lud@clinica.br",
	accessToken: "tok",
	syncToken: "sync-1",
};

const bloco = (over: Partial<BlocoExterno> = {}): BlocoExterno => ({
	externalEventId: "g1",
	startsAt: new Date("2026-09-01T15:00:00Z"),
	endsAt: new Date("2026-09-01T16:00:00Z"),
	titulo: "Consulta médica",
	cancelado: false,
	...over,
});

function ambiente(resposta: { blocos: BlocoExterno[]; syncToken: string } | CalendarError[]) {
	const salvos: BlocoExterno[] = [];
	const removidos: string[] = [];
	const estados: Array<{ status: StatusDoVinculo; mensagem: string | null }> = [];
	const syncs: string[] = [];
	const chamadas: Array<string | null> = [];
	let i = 0;

	const calendario: CalendarProvider = {
		provider: "google",
		upsert: async () => {
			throw new Error("pull não escreve");
		},
		remove: async () => {
			throw new Error("pull não escreve");
		},
		watch: async () => ({ channelId: "c", expiresAt: AGORA }),
		pullBlocks: async (l) => {
			chamadas.push(l.syncToken);
			if (Array.isArray(resposta)) {
				const erro = resposta[Math.min(i++, resposta.length - 1)];
				if (erro) throw erro;
			}
			return resposta as { blocos: BlocoExterno[]; syncToken: string };
		},
	};

	const portas: PortasDoPull = {
		calendario,
		salvarBlocos: async (_id, b) => {
			salvos.push(...b);
		},
		removerBlocos: async (_id, ids) => {
			removidos.push(...ids);
		},
		registrarSync: async (_id, t) => {
			syncs.push(t);
		},
		registrarEstado: async (_id, status, mensagem) => {
			estados.push({ status, mensagem });
		},
	};

	return { portas, salvos, removidos, estados, syncs, chamadas };
}

describe("o que entra é bloqueio, e só bloqueio", () => {
	it("evento do Google vira bloco gravado", async () => {
		const { portas, salvos } = ambiente({ blocos: [bloco()], syncToken: "sync-2" });
		const r = await puxarBloqueios(link, portas, AGORA);

		expect(r.status).toBe("connected");
		expect(r.blocosGravados).toBe(1);
		expect(salvos[0]?.externalEventId).toBe("g1");
	});

	it("as portas do pull não oferecem criar cliente, agendamento nem atendimento", () => {
		/**
		 * A garantia é uma **ausência**, e ela é do tipo, não da disciplina de
		 * quem escreve. Não há operação para chamar; o modo de falha que isso
		 * previne é uma paciente fictícia numa agenda real.
		 */
		const { portas } = ambiente({ blocos: [], syncToken: "s" });
		const metodos = Object.keys(portas).sort();
		expect(metodos).toEqual([
			"calendario",
			"registrarEstado",
			"registrarSync",
			"removerBlocos",
			"salvarBlocos",
		]);
		for (const m of metodos) {
			expect(m).not.toMatch(/client|appointment|attendance|cliente|atendimento|agendamento/i);
		}
	});

	it("evento com nome de pessoa continua sendo bloco", async () => {
		const { portas, salvos } = ambiente({
			blocos: [bloco({ titulo: "Maria Souza 14h - retorno" })],
			syncToken: "s",
		});
		await puxarBloqueios(link, portas, AGORA);

		// O título é guardado para o dono ver; não vira cliente nem serviço.
		expect(Object.keys(salvos[0] as object).sort()).toEqual([
			"cancelado",
			"endsAt",
			"externalEventId",
			"startsAt",
			"titulo",
		]);
	});

	it("evento apagado no Google é removido, não gravado", async () => {
		const { portas, salvos, removidos } = ambiente({
			blocos: [bloco({ externalEventId: "g1" }), bloco({ externalEventId: "g2", cancelado: true })],
			syncToken: "s",
		});
		const r = await puxarBloqueios(link, portas, AGORA);

		expect(salvos.map((b) => b.externalEventId)).toEqual(["g1"]);
		expect(removidos).toEqual(["g2"]);
		expect(r.blocosRemovidos).toBe(1);
	});
});

describe("`syncToken` vencido recomeça, uma vez só", () => {
	it("o Google manda recomeçar e a segunda tentativa vai sem token", async () => {
		const salvos: BlocoExterno[] = [];
		const chamadas: Array<string | null> = [];
		let primeira = true;

		const portas: PortasDoPull = {
			calendario: {
				provider: "google",
				upsert: async () => {
					throw new Error("x");
				},
				remove: async () => {
					throw new Error("x");
				},
				watch: async () => ({ channelId: "c", expiresAt: AGORA }),
				pullBlocks: async (l) => {
					chamadas.push(l.syncToken);
					if (primeira) {
						primeira = false;
						throw new CalendarError("sync_token_invalido", "recomece");
					}
					return { blocos: [bloco()], syncToken: "sync-novo" };
				},
			},
			salvarBlocos: async (_i, b) => {
				salvos.push(...b);
			},
			removerBlocos: async () => {},
			registrarSync: async () => {},
			registrarEstado: async () => {},
		};

		const r = await puxarBloqueios(link, portas, AGORA);
		expect(chamadas).toEqual(["sync-1", null]);
		expect(r.recomecou).toBe(true);
		expect(r.status).toBe("connected");
		expect(salvos).toHaveLength(1);
		expect(r.mensagem).toMatch(/refeita do início/);
	});

	it("token inválido duas vezes vira erro, não laço", async () => {
		const { portas, estados } = ambiente([
			new CalendarError("sync_token_invalido", "x"),
			new CalendarError("sync_token_invalido", "x"),
		]);
		const r = await puxarBloqueios(link, portas, AGORA);
		expect(r.status).toBe("error");
		expect(estados).toHaveLength(1);
	});
});

describe("token expirado não derruba a execução noturna", () => {
	it("vira `expired`, com frase para a clínica, sem lançar", async () => {
		const { portas, estados } = ambiente([new CalendarError("token_expirado", "401")]);
		const r = await puxarBloqueios(link, portas, AGORA);

		expect(r.status).toBe("expired");
		expect(estados[0]).toMatchObject({ status: "expired" });
		expect(r.mensagem).toMatch(/expirou.*Reconecte/i);
	});

	it("acesso revogado vira `revoked`, e a frase diz que nada foi perdido", async () => {
		const { portas } = ambiente([new CalendarError("acesso_revogado", "403")]);
		const r = await puxarBloqueios(link, portas, AGORA);
		expect(r.status).toBe("revoked");
		expect(r.mensagem).toMatch(/Nada foi perdido/);
	});

	it.each([
		["limite_de_taxa" as const, /diminuir o ritmo/],
		["indisponivel" as const, /não respondeu agora/],
	])("%s vira `error` transitório", async (motivo, frase) => {
		const { portas } = ambiente([new CalendarError(motivo, "x")]);
		const r = await puxarBloqueios(link, portas, AGORA);
		expect(r.status).toBe("error");
		expect(r.mensagem).toMatch(frase);
	});

	it("nenhuma frase de falha usa jargão de HTTP", async () => {
		for (const motivo of [
			"token_expirado",
			"acesso_revogado",
			"limite_de_taxa",
			"indisponivel",
		] as const) {
			const { portas } = ambiente([new CalendarError(motivo, "401 Unauthorized")]);
			const r = await puxarBloqueios(link, portas, AGORA);
			expect(r.mensagem).not.toMatch(/401|403|429|token|sync|null|HTTP/i);
		}
	});

	it("o `syncToken` não é gravado quando a passada falha", async () => {
		// Gravar um token de uma chamada que não trouxe nada pularia eventos.
		const { portas, syncs } = ambiente([new CalendarError("indisponivel", "500")]);
		await puxarBloqueios(link, portas, AGORA);
		expect(syncs).toEqual([]);
	});
});

describe("canal de push vencido cai para polling", () => {
	it("sem canal, é polling e precisa criar um", () => {
		expect(modoDeSincronizacao(null, AGORA)).toEqual({ modo: "polling", precisaRenovar: true });
	});

	it("canal vencido é polling, não silêncio", () => {
		/**
		 * O pior modo de falha de uma integração é ficar em silêncio achando que
		 * está sincronizado, enquanto a agenda mostra livre um horário ocupado.
		 */
		const vencido = new Date(AGORA.getTime() - 1000);
		expect(modoDeSincronizacao(vencido, AGORA)).toEqual({ modo: "polling", precisaRenovar: true });
	});

	it("perto de vencer continua em push, mas já pede renovação", () => {
		const quase = new Date(AGORA.getTime() + FOLGA_DE_RENOVACAO_MS - 1000);
		expect(modoDeSincronizacao(quase, AGORA)).toEqual({ modo: "push", precisaRenovar: true });
	});

	it("com folga, nem renova nem varre", () => {
		const longe = new Date(AGORA.getTime() + 5 * 24 * 60 * 60 * 1000);
		expect(modoDeSincronizacao(longe, AGORA)).toEqual({ modo: "push", precisaRenovar: false });
	});

	it("a folga é menor que os 7 dias que o Google dá", () => {
		// Renovar só no vencimento chega sempre atrasado.
		expect(FOLGA_DE_RENOVACAO_MS).toBeLessThan(7 * 24 * 60 * 60 * 1000);
	});
});
