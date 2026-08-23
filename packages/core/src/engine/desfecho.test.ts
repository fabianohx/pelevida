import { describe, expect, it } from "vitest";
import {
	aprendizado,
	atribuir,
	converteu,
	type EventoDaCliente,
	JANELA_DE_ATRIBUICAO_DIAS,
	type OportunidadeParaAtribuir,
} from "./desfecho";

const ENVIO = "2026-08-01";

function somar(dias: number): string {
	const d = new Date(`${ENVIO}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + dias);
	return d.toISOString().slice(0, 10);
}

const oportunidade = (over: Partial<OportunidadeParaAtribuir> = {}): OportunidadeParaAtribuir => ({
	id: "o1",
	clientId: "c1",
	especie: "lapsed",
	enviadaEm: ENVIO,
	...over,
});

const evento = (over: Partial<EventoDaCliente> = {}): EventoDaCliente => ({
	clientId: "c1",
	dia: somar(5),
	tipo: "booking",
	valorCents: 0,
	...over,
});

describe("a atribuição", () => {
	it("liga o agendamento à oportunidade que o precedeu", () => {
		/** O critério da tarefa. */
		const d = atribuir(oportunidade(), [evento()]);
		expect(d?.marcou).toBe(true);
	});

	it("evento ANTES do envio não conta", () => {
		/**
		 * É o erro que faria toda mensagem parecer eficaz: quem já tinha horário
		 * marcado sempre "converte".
		 */
		const d = atribuir(oportunidade(), [evento({ dia: somar(-3) })]);
		expect(d?.marcou).toBe(false);
	});

	it("dentro da janela conta; fora não", () => {
		const dentro = atribuir(oportunidade(), [evento({ dia: somar(JANELA_DE_ATRIBUICAO_DIAS) })]);
		const fora = atribuir(oportunidade(), [evento({ dia: somar(JANELA_DE_ATRIBUICAO_DIAS + 1) })]);
		expect(dentro?.marcou).toBe(true);
		expect(fora?.marcou).toBe(false);
	});

	it("evento de outra cliente não conta", () => {
		const d = atribuir(oportunidade(), [evento({ clientId: "outra" })]);
		expect(d?.marcou).toBe(false);
	});

	it("mensagem que nunca saiu não tem desfecho", () => {
		expect(atribuir(oportunidade({ enviadaEm: null }), [evento()])).toBeNull();
	});

	it("a compra soma o valor", () => {
		const d = atribuir(oportunidade(), [
			evento({ tipo: "purchase", valorCents: 30_000 }),
			evento({ tipo: "purchase", valorCents: 20_000, dia: somar(10) }),
		]);
		expect(d?.compradoCents).toBe(50_000);
	});

	it("sem nada na janela, diz isso", () => {
		const d = atribuir(oportunidade(), []);
		expect(d?.explicacao).toBe("Sem retorno na janela de 30 dias.");
	});

	it("a frase diz 'depois da mensagem', não 'por causa dela'", () => {
		/** A cliente pode ter voltado sozinha, e o produto não mente sobre isso. */
		const d = atribuir(oportunidade(), [evento()]);
		expect(d?.explicacao).toMatch(/^Depois da mensagem:/);
		expect(d?.explicacao).not.toMatch(/por causa|graças/i);
	});
});

describe("o que conta como conversão", () => {
	it("marcar conta", () => {
		const d = atribuir(oportunidade(), [evento()]);
		expect(converteu(d as NonNullable<typeof d>)).toBe(true);
	});

	it("comprar conta", () => {
		const d = atribuir(oportunidade(), [evento({ tipo: "purchase", valorCents: 1000 })]);
		expect(converteu(d as NonNullable<typeof d>)).toBe(true);
	});

	it("só responder NÃO conta", () => {
		/** "Obrigada, depois eu vejo" é uma resposta. Contá-la infla a taxa. */
		const d = atribuir(oportunidade(), [evento({ tipo: "reply" })]);
		expect(d?.respondeu).toBe(true);
		expect(converteu(d as NonNullable<typeof d>)).toBe(false);
	});
});

describe("o aprendizado por espécie", () => {
	it("conta enviadas, convertidas e receita", () => {
		const d1 = atribuir(oportunidade({ id: "a" }), [
			evento({ tipo: "purchase", valorCents: 50_000 }),
		]);
		const d2 = atribuir(oportunidade({ id: "b" }), []);

		const a = aprendizado([
			{ especie: "lapsed", desfecho: d1 as NonNullable<typeof d1> },
			{ especie: "lapsed", desfecho: d2 as NonNullable<typeof d2> },
		]);

		expect(a[0]?.enviadas).toBe(2);
		expect(a[0]?.converteram).toBe(1);
		expect(a[0]?.receitaCents).toBe(50_000);
		expect(a[0]?.explicacao).toMatch(/1 de 2 viraram retorno/);
	});

	it("separa por espécie", () => {
		const d = atribuir(oportunidade(), [evento()]);
		const a = aprendizado([
			{ especie: "lapsed", desfecho: d as NonNullable<typeof d> },
			{ especie: "birthday", desfecho: d as NonNullable<typeof d> },
		]);
		expect(a).toHaveLength(2);
	});

	it("lista vazia não inventa aprendizado", () => {
		expect(aprendizado([])).toEqual([]);
	});
});
