import { describe, expect, it, vi } from "vitest";
import { instanteLocal } from "./booking";
import { avisarSobreVaga, confirmarVaga, type PortasDaVaga, textoDoAviso } from "./vaga";
import type { EntradaDaEspera, VagaAberta } from "./waitlist";

const vaga: VagaAberta = {
	startsAt: instanteLocal("2026-09-01", "14:00"),
	endsAt: instanteLocal("2026-09-01", "15:00"),
	serviceId: "radio",
	professionalId: "taina",
};

const entrada = (over: Partial<EntradaDaEspera> & { id: string }): EntradaDaEspera => ({
	clientId: `c-${over.id}`,
	nome: over.id,
	serviceId: null,
	professionalId: null,
	earliest: null,
	latest: null,
	avisos: 0,
	respostas: 0,
	minutosMedioAteResponder: null,
	criadaEm: instanteLocal("2026-08-01", "10:00"),
	...over,
});

function portas(fila: EntradaDaEspera[], jaGravadas: string[] = []): PortasDaVaga {
	return {
		lerFila: async () => fila,
		abrirVaga: async () => "vaga-1",
		registrarAvisos: async (_o: string, ids: readonly string[]) =>
			ids.filter((i) => !jaGravadas.includes(i)),
	};
}

describe("o aviso sai no cancelamento", () => {
	it("abre a vaga e devolve as mensagens prontas para enviar", async () => {
		const r = await avisarSobreVaga(vaga, "ag-1", portas([entrada({ id: "a", nome: "Ana" })]));
		expect(r.offerId).toBe("vaga-1");
		expect(r.avisos).toHaveLength(1);
		expect(r.avisos[0]?.texto).toMatch(/Ana/);
	});

	it("a vaga é gravada mesmo com a fila vazia", async () => {
		/**
		 * O horário livre é um fato independente de haver alguém querendo. E
		 * alguém pode entrar na lista cinco minutos depois.
		 */
		const abrir = vi.fn(async (_v: VagaAberta, _a: string | null) => "vaga-1");
		const r = await avisarSobreVaga(vaga, null, { ...portas([]), abrirVaga: abrir });
		expect(abrir).toHaveBeenCalledOnce();
		expect(r.avisos).toEqual([]);
	});

	it("avisa no máximo três, mesmo com fila grande", async () => {
		const fila = Array.from({ length: 9 }, (_, i) => entrada({ id: `p${i}` }));
		const r = await avisarSobreVaga(vaga, "ag-1", portas(fila));
		expect(r.avisos).toHaveLength(3);
	});

	it("quem o banco recusou por já ter aviso não recebe mensagem", async () => {
		/**
		 * A unicidade `(offer_id, entry_id)` é a fonte da verdade sobre quem já
		 * foi avisada. Se ela recusou, mandar mesmo assim é mandar duas vezes.
		 */
		const fila = [entrada({ id: "a" }), entrada({ id: "b" })];
		const r = await avisarSobreVaga(vaga, "ag-1", portas(fila, ["a"]));
		expect(r.avisos.map((x) => x.entradaId)).toEqual(["b"]);
	});

	it("não escreve nada antes de a vaga existir", async () => {
		const ordem: string[] = [];
		await avisarSobreVaga(vaga, "ag-1", {
			lerFila: async () => {
				ordem.push("fila");
				return [entrada({ id: "a" })];
			},
			abrirVaga: async () => {
				ordem.push("vaga");
				return "vaga-1";
			},
			registrarAvisos: async (_o, ids) => {
				ordem.push("avisos");
				return [...ids];
			},
		});
		expect(ordem).toEqual(["vaga", "fila", "avisos"]);
	});
});

describe("o texto do convite", () => {
	it("diz o horário em português, com o primeiro nome", () => {
		const t = textoDoAviso("Ana Paula Souza", vaga);
		expect(t).toMatch(/^Oi, Ana!/);
		expect(t).toMatch(/14:00/);
		expect(t).toMatch(/setembro/);
	});

	it("não conta que alguém cancelou", () => {
		/**
		 * Quem cancelou tem direito de que isso não seja anunciado, e a
		 * informação não ajuda em nada quem está sendo convidada.
		 */
		expect(textoDoAviso("Ana", vaga)).not.toMatch(/cancel|desmarc|desist/i);
	});

	it("avisa que é por ordem de confirmação", () => {
		expect(textoDoAviso("Ana", vaga)).toMatch(/confirmar primeiro/);
	});
});

describe("confirmar a vaga", () => {
	const relogio = { now: () => new Date("2026-08-22T12:00:00Z"), timeZone: "America/Sao_Paulo" };

	it("quem chega numa vaga livre leva", async () => {
		const r = await confirmarVaga(
			"v1",
			"a",
			{
				tentarTomar: async () => ({ confirmadaPor: "a" }),
				registrarResposta: async () => {},
			},
			relogio,
		);
		expect(r.aceita).toBe(true);
	});

	it("quem chega depois recebe a notícia, não silêncio", async () => {
		const r = await confirmarVaga(
			"v1",
			"b",
			{
				tentarTomar: async () => ({ confirmadaPor: "a" }),
				registrarResposta: async () => {},
			},
			relogio,
		);
		expect(r.aceita).toBe(false);
		expect(r.mensagemParaEla).toMatch(/continua na lista/);
	});

	it("a resposta de quem perdeu também conta", async () => {
		/**
		 * Contar só as vitórias faria a fila medir sorte, não rapidez — e quem
		 * responde em dois minutos e perde cairia para o fim da próxima fila.
		 */
		const registrar = vi.fn(async (_o: string, _e: string, _q: Date) => {});
		await confirmarVaga(
			"v1",
			"b",
			{ tentarTomar: async () => ({ confirmadaPor: "a" }), registrarResposta: registrar },
			relogio,
		);
		expect(registrar).toHaveBeenCalledWith("v1", "b", new Date("2026-08-22T12:00:00Z"));
	});

	it("a resposta é registrada antes da disputa", async () => {
		// Ao contrário: quem perde a corrida sai da transação sem ter respondido.
		const ordem: string[] = [];
		await confirmarVaga(
			"v1",
			"b",
			{
				tentarTomar: async () => {
					ordem.push("tomar");
					return { confirmadaPor: "a" };
				},
				registrarResposta: async () => {
					ordem.push("responder");
				},
			},
			relogio,
		);
		expect(ordem).toEqual(["responder", "tomar"]);
	});
});
