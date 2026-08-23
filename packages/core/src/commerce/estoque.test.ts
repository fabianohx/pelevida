import { describe, expect, it } from "vitest";
import {
	atencaoDoLote,
	DIAS_DE_AVISO_DE_VALIDADE,
	fraseDoLote,
	type Lote,
	manchetes,
	ordenarPorAtencao,
	planejarBaixa,
} from "./estoque";

const HOJE = new Date("2026-09-01T14:00:00Z");

const lote = (over: Partial<Lote> & { id: string }): Lote => ({
	productId: "toxina",
	produto: "Botox 100U",
	codigo: "L-1",
	venceEm: null,
	quantidade: 10,
	minimo: 2,
	custoUnitarioCents: 80000,
	...over,
});

describe("a atenção de um lote", () => {
	it("zerado acabou", () => {
		expect(atencaoDoLote(lote({ id: "a", quantidade: 0 }), HOJE)).toBe("acabou");
	});

	it("no mínimo está acabando", () => {
		expect(atencaoDoLote(lote({ id: "a", quantidade: 2, minimo: 2 }), HOJE)).toBe("acabando");
	});

	it("acima do mínimo está ok", () => {
		expect(atencaoDoLote(lote({ id: "a", quantidade: 3, minimo: 2 }), HOJE)).toBe("ok");
	});

	it("vencido é vencido, mesmo cheio", () => {
		const l = lote({ id: "a", quantidade: 50, venceEm: new Date("2026-08-31") });
		expect(atencaoDoLote(l, HOJE)).toBe("vencido");
	});

	it("vence hoje ainda não está vencido", () => {
		const l = lote({ id: "a", venceEm: new Date("2026-09-01") });
		expect(atencaoDoLote(l, HOJE)).toBe("vence");
	});

	it("validade ganha de quantidade na ordem de atenção", () => {
		/**
		 * Um lote cheio que vence em duas semanas é problema maior que um lote
		 * quase acabando.
		 */
		const l = lote({ id: "a", quantidade: 50, minimo: 2, venceEm: new Date("2026-09-15") });
		expect(atencaoDoLote(l, HOJE)).toBe("vence");
	});

	it("o aviso de validade começa em sessenta dias", () => {
		const dentro = new Date(HOJE.getTime() + (DIAS_DE_AVISO_DE_VALIDADE - 1) * 86400000);
		const fora = new Date(HOJE.getTime() + (DIAS_DE_AVISO_DE_VALIDADE + 1) * 86400000);
		expect(atencaoDoLote(lote({ id: "a", venceEm: dentro }), HOJE)).toBe("vence");
		expect(atencaoDoLote(lote({ id: "b", venceEm: fora }), HOJE)).toBe("ok");
	});

	it("sem validade nunca vence", () => {
		expect(atencaoDoLote(lote({ id: "a" }), HOJE)).toBe("ok");
	});
});

describe("de qual lote tirar", () => {
	it("o que vence primeiro", () => {
		/** Um frasco de toxina vencido é R$ 800 no lixo. */
		const r = planejarBaixa(
			[
				lote({ id: "longe", venceEm: new Date("2027-01-01") }),
				lote({ id: "perto", venceEm: new Date("2026-10-01") }),
			],
			"toxina",
			1,
			HOJE,
		);
		expect(r.ok && r.baixas).toEqual([{ lotId: "perto", quantidade: 1 }]);
	});

	it("sem validade vai por último", () => {
		const r = planejarBaixa(
			[lote({ id: "sem" }), lote({ id: "com", venceEm: new Date("2027-06-01") })],
			"toxina",
			1,
			HOJE,
		);
		expect(r.ok && r.baixas[0]?.lotId).toBe("com");
	});

	it("espalha por vários lotes quando um não cobre", () => {
		/**
		 * Recusar porque nenhum lote sozinho cobre seria recusar uma venda que o
		 * estoque tem, só que espalhada.
		 */
		const r = planejarBaixa(
			[
				lote({ id: "a", quantidade: 3, venceEm: new Date("2026-10-01") }),
				lote({ id: "b", quantidade: 5, venceEm: new Date("2026-11-01") }),
			],
			"toxina",
			6,
			HOJE,
		);
		expect(r.ok && r.baixas).toEqual([
			{ lotId: "a", quantidade: 3 },
			{ lotId: "b", quantidade: 3 },
		]);
	});

	it("lote vencido não conta como estoque", () => {
		/** Vencido em prateleira é descarte esperando alguém reparar. */
		const r = planejarBaixa(
			[lote({ id: "vencido", quantidade: 99, venceEm: new Date("2026-08-01") })],
			"toxina",
			1,
			HOJE,
		);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.disponivel).toBe(0);
		expect(r.mensagem).toBe("Sem estoque deste produto.");
	});

	it("estoque insuficiente diz quanto tem", () => {
		const r = planejarBaixa([lote({ id: "a", quantidade: 2 })], "toxina", 5, HOJE);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.mensagem).toMatch(/Só há 2 em estoque/);
	});

	it("produto sem lote nenhum", () => {
		expect(planejarBaixa([], "toxina", 1, HOJE).ok).toBe(false);
	});

	it("lote de outro produto não é usado", () => {
		const r = planejarBaixa([lote({ id: "a", productId: "outro" })], "toxina", 1, HOJE);
		expect(r.ok).toBe(false);
	});

	it("tirar exatamente tudo passa", () => {
		const r = planejarBaixa([lote({ id: "a", quantidade: 4 })], "toxina", 4, HOJE);
		expect(r.ok && r.baixas).toEqual([{ lotId: "a", quantidade: 4 }]);
	});
});

describe("as manchetes", () => {
	it("conta por produto, não por lote", () => {
		/**
		 * Três lotes zerados do mesmo produto são um problema, não três — e "12
		 * acabaram" quando são quatro produtos é manchete em que ninguém
		 * acredita na segunda vez.
		 */
		const m = manchetes(
			[
				lote({ id: "a", quantidade: 0 }),
				lote({ id: "b", quantidade: 0, codigo: "L-2" }),
				lote({ id: "c", quantidade: 0, codigo: "L-3" }),
			],
			HOJE,
		);
		expect(m.acabou).toBe(1);
	});

	it("um lote com saldo tira o produto de 'acabou'", () => {
		const m = manchetes(
			[lote({ id: "a", quantidade: 0 }), lote({ id: "b", quantidade: 10, codigo: "L-2" })],
			HOJE,
		);
		expect(m.acabou).toBe(0);
	});

	it("vencido conta como acabou, porque não pode ser usado", () => {
		const m = manchetes([lote({ id: "a", quantidade: 9, venceEm: new Date("2026-01-01") })], HOJE);
		expect(m.acabou).toBe(1);
	});

	it("vencendo e acabando são contagens separadas", () => {
		const m = manchetes(
			[
				lote({ id: "a", productId: "p1", quantidade: 1, minimo: 5 }),
				lote({ id: "b", productId: "p2", quantidade: 20, venceEm: new Date("2026-09-20") }),
			],
			HOJE,
		);
		expect(m).toEqual({ acabou: 0, acabando: 1, vence: 1 });
	});

	it("estoque saudável não gera manchete", () => {
		expect(manchetes([lote({ id: "a" })], HOJE)).toEqual({ acabou: 0, acabando: 0, vence: 0 });
	});
});

describe("a ordem da lista", () => {
	it("o que precisa de ação vem primeiro", () => {
		/** O que precisa de ação nunca fica abaixo da dobra. */
		const ordenados = ordenarPorAtencao(
			[
				lote({ id: "ok" }),
				lote({ id: "acabando", quantidade: 1, minimo: 5 }),
				lote({ id: "acabou", quantidade: 0 }),
				lote({ id: "vence", venceEm: new Date("2026-09-10") }),
			],
			HOJE,
		);
		expect(ordenados.map((l) => l.id)).toEqual(["acabou", "vence", "acabando", "ok"]);
	});
});

describe("a frase do lote", () => {
	it("vencendo mostra quantos dias faltam", () => {
		const f = fraseDoLote(lote({ id: "a", venceEm: new Date("2026-09-11") }), HOJE);
		expect(f).toMatch(/vence em 10 dias/);
	});

	it("vence hoje é dito assim", () => {
		expect(fraseDoLote(lote({ id: "a", venceEm: new Date("2026-09-01") }), HOJE)).toMatch(
			/vence hoje/,
		);
	});

	it("acabando mostra o mínimo, para a frase justificar o alerta", () => {
		expect(fraseDoLote(lote({ id: "a", quantidade: 2, minimo: 5 }), HOJE)).toMatch(/mínimo é 5/);
	});

	it("vencido fala de descarte, não de estoque", () => {
		const f = fraseDoLote(lote({ id: "a", venceEm: new Date("2026-01-01") }), HOJE);
		expect(f).toMatch(/descarte/);
	});
});
