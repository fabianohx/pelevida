import { describe, expect, it } from "vitest";
import { instanteLocal } from "./booking";
import {
	AVISOS_POR_VAGA,
	cabemNaVaga,
	type EntradaDaEspera,
	ordenarPorVelocidade,
	planejarAvisos,
	responderConfirmacao,
	type VagaAberta,
} from "./waitlist";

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

describe("quem cabe na vaga", () => {
	it("preferência nula é curinga", () => {
		const f = [entrada({ id: "qualquer" })];
		expect(cabemNaVaga(f, vaga).map((e) => e.id)).toEqual(["qualquer"]);
	});

	it("serviço diferente fica de fora", () => {
		const f = [entrada({ id: "drenagem", serviceId: "drena" })];
		expect(cabemNaVaga(f, vaga)).toEqual([]);
	});

	it("quem pediu outra profissional não é chamada", () => {
		/**
		 * Quem escreveu "com a Tainá" não quer a agenda de outra pessoa. Chamar
		 * assim mesmo é o tipo de aviso que ensina a ignorar avisos.
		 */
		const f = [entrada({ id: "so-lud", professionalId: "ludmilla" })];
		expect(cabemNaVaga(f, vaga)).toEqual([]);
	});

	it("quem pediu essa profissional é chamada", () => {
		const f = [entrada({ id: "so-taina", professionalId: "taina" })];
		expect(cabemNaVaga(f, vaga).map((e) => e.id)).toEqual(["so-taina"]);
	});

	it("janela que não alcança a vaga fica de fora", () => {
		const f = [
			entrada({
				id: "so-de-manha",
				earliest: instanteLocal("2026-09-01", "08:00"),
				latest: instanteLocal("2026-09-01", "12:00"),
			}),
		];
		expect(cabemNaVaga(f, vaga)).toEqual([]);
	});

	it("janela que encosta na vaga entra", () => {
		const f = [
			entrada({
				id: "tarde",
				earliest: instanteLocal("2026-09-01", "13:00"),
				latest: instanteLocal("2026-09-01", "18:00"),
			}),
		];
		expect(cabemNaVaga(f, vaga).map((e) => e.id)).toEqual(["tarde"]);
	});

	it("quem já foi avisada desta vaga não é avisada de novo", () => {
		const f = [entrada({ id: "a" }), entrada({ id: "b" })];
		expect(cabemNaVaga(f, vaga, new Set(["a"])).map((e) => e.id)).toEqual(["b"]);
	});
});

describe("ordem por velocidade de resposta", () => {
	it("quem responde rápido vem antes de quem responde devagar", () => {
		/**
		 * A vaga das 14h vale até as 14h. Chamar primeiro quem responde em
		 * quinze minutos é a diferença entre preencher e não preencher.
		 */
		const rapida = entrada({ id: "rapida", avisos: 4, respostas: 4, minutosMedioAteResponder: 10 });
		const lenta = entrada({ id: "lenta", avisos: 4, respostas: 4, minutosMedioAteResponder: 120 });
		expect(ordenarPorVelocidade([lenta, rapida]).map((c) => c.entrada.id)).toEqual([
			"rapida",
			"lenta",
		]);
	});

	it("quem nunca responde vai para o fim", () => {
		const responde = entrada({
			id: "responde",
			avisos: 4,
			respostas: 3,
			minutosMedioAteResponder: 20,
		});
		const muda = entrada({ id: "muda", avisos: 6, respostas: 0 });
		expect(ordenarPorVelocidade([muda, responde]).map((c) => c.entrada.id)).toEqual([
			"responde",
			"muda",
		]);
	});

	it("quem nunca foi avisada entra no meio, não no fim", () => {
		/**
		 * Ordenar novata por último cria uma fila em que quem nunca respondeu
		 * nunca é chamada, e portanto nunca acumula histórico. A lista congela
		 * nos mesmos três nomes.
		 */
		const nova = entrada({ id: "nova" });
		const boa = entrada({ id: "boa", avisos: 5, respostas: 5, minutosMedioAteResponder: 5 });
		const ruim = entrada({ id: "ruim", avisos: 5, respostas: 0 });

		expect(ordenarPorVelocidade([ruim, nova, boa]).map((c) => c.entrada.id)).toEqual([
			"boa",
			"nova",
			"ruim",
		]);
	});

	it("empate cai na antiguidade", () => {
		const velha = entrada({ id: "velha", criadaEm: instanteLocal("2026-07-01", "10:00") });
		const nova = entrada({ id: "nova", criadaEm: instanteLocal("2026-08-15", "10:00") });
		expect(ordenarPorVelocidade([nova, velha]).map((c) => c.entrada.id)).toEqual(["velha", "nova"]);
	});

	it("sem dado nenhum, a fila é a de chegada", () => {
		const a = entrada({ id: "a", criadaEm: instanteLocal("2026-07-01", "10:00") });
		const b = entrada({ id: "b", criadaEm: instanteLocal("2026-07-02", "10:00") });
		const c = entrada({ id: "c", criadaEm: instanteLocal("2026-07-03", "10:00") });
		expect(ordenarPorVelocidade([c, a, b]).map((x) => x.entrada.id)).toEqual(["a", "b", "c"]);
	});
});

describe("quantas pessoas avisar", () => {
	it("avisa três, não a fila inteira", () => {
		/**
		 * Avisar dez para uma vaga faz nove receberem "já foi preenchida", o que
		 * ensina rápido a ignorar a clínica.
		 */
		const fila = Array.from({ length: 10 }, (_, i) => entrada({ id: `p${i}` }));
		const plano = planejarAvisos(fila, vaga);
		expect(plano.avisar).toHaveLength(AVISOS_POR_VAGA);
		expect(plano.naReserva).toHaveLength(7);
	});

	it("fila menor que o limite avisa todo mundo que cabe", () => {
		const plano = planejarAvisos([entrada({ id: "a" }), entrada({ id: "b" })], vaga);
		expect(plano.avisar.map((e) => e.id)).toEqual(["a", "b"]);
		expect(plano.naReserva).toEqual([]);
	});

	it("ninguém compatível não vira aviso para incompatível", () => {
		const fila = [entrada({ id: "outra", professionalId: "ludmilla" })];
		expect(planejarAvisos(fila, vaga).avisar).toEqual([]);
	});

	it("os avisados são os melhores da fila, nessa ordem", () => {
		const fila = [
			entrada({ id: "lenta", avisos: 3, respostas: 3, minutosMedioAteResponder: 200 }),
			entrada({ id: "rapida", avisos: 3, respostas: 3, minutosMedioAteResponder: 5 }),
			entrada({ id: "media", avisos: 3, respostas: 2, minutosMedioAteResponder: 20 }),
			entrada({ id: "muda", avisos: 3, respostas: 0 }),
		];
		expect(planejarAvisos(fila, vaga).avisar.map((e) => e.id)).toEqual([
			"rapida",
			"media",
			"lenta",
		]);
	});
});

describe("a primeira que confirma leva", () => {
	it("vaga livre: aceita", () => {
		const r = responderConfirmacao({ confirmadaPor: null }, "a");
		expect(r.aceita).toBe(true);
		expect(r.mensagemParaEla).toMatch(/o horário é seu/);
	});

	it("já confirmada por outra: recusa, e diz o que acontece agora", () => {
		/**
		 * Silêncio depois de "quero sim" é como uma cliente aparece na clínica
		 * achando que tem horário.
		 */
		const r = responderConfirmacao({ confirmadaPor: "a" }, "b");
		expect(r.aceita).toBe(false);
		expect(r.mensagemParaEla).toMatch(/preenchido por outra pessoa/);
		expect(r.mensagemParaEla).toMatch(/continua na lista/);
	});

	it("a mesma pessoa confirmando duas vezes não perde a vaga", () => {
		// Toque duplo no botão do WhatsApp não pode tirar o horário de quem
		// acabou de ganhá-lo.
		expect(responderConfirmacao({ confirmadaPor: "a" }, "a").aceita).toBe(true);
	});

	it("nenhuma mensagem usa jargão", () => {
		for (const estado of [{ confirmadaPor: null }, { confirmadaPor: "outra" }]) {
			const r = responderConfirmacao(estado, "a");
			// Fronteira de palavra: sem ela, "id" casa dentro de "preenchido".
			expect(r.mensagemParaEla).not.toMatch(/\b(null|slot|id|status|waitlist)\b/i);
		}
	});
});
