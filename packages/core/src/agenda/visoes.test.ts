import { describe, expect, it } from "vitest";
import { instanteLocal } from "./booking";
import {
	CORES_DE_PROFISSIONAL,
	type ItemDaSemana,
	legendaDeProfissionais,
	montarMes,
	montarSemana,
	segundaDaSemana,
} from "./visoes";

describe("cor por profissional", () => {
	it("segue a entidade, em ordem fixa de nome", () => {
		/**
		 * Ordem por nome, não por volume. Se a cor seguisse o rank, um filtro
		 * que remove uma pessoa repintaria todas as outras — e a semana passada
		 * deixaria de ser comparável com esta.
		 */
		const l = legendaDeProfissionais([
			{ id: "2", nome: "Tainá Moraes" },
			{ id: "1", nome: "Ludmilla Rabelo" },
		]);
		expect(l.map((x) => x.nome)).toEqual(["Ludmilla Rabelo", "Tainá Moraes"]);
		expect(l[0]?.cor).toBe("chart-1");
		expect(l[1]?.cor).toBe("chart-2");
	});

	it("a mesma pessoa mantém a cor quando outra entra depois no alfabeto", () => {
		const antes = legendaDeProfissionais([{ id: "1", nome: "Ana" }]);
		const depois = legendaDeProfissionais([
			{ id: "1", nome: "Ana" },
			{ id: "2", nome: "Zuleica" },
		]);
		expect(depois.find((x) => x.id === "1")?.cor).toBe(antes[0]?.cor);
	});

	it("do sexto em diante vira 'outros', em vez de ciclar a paleta", () => {
		// A paleta tem cinco slots e não se cicla. Uma sexta série vira "Outros".
		const nomes = ["A", "B", "C", "D", "E", "F", "G"].map((n) => ({ id: n, nome: `${n} Silva` }));
		const l = legendaDeProfissionais(nomes);
		expect(l.slice(0, 5).map((x) => x.cor)).toEqual([...CORES_DE_PROFISSIONAL]);
		expect(l.slice(5).map((x) => x.cor)).toEqual(["outros", "outros"]);
	});

	it("cada um tem sigla, para a cor não ser o único portador de sentido", () => {
		const l = legendaDeProfissionais([{ id: "1", nome: "Ludmilla Rabelo" }]);
		expect(l[0]?.sigla).toBe("LR");
	});

	it("nome de uma palavra vira uma letra, sem quebrar", () => {
		expect(legendaDeProfissionais([{ id: "1", nome: "Tainá" }])[0]?.sigla).toBe("T");
	});
});

describe("semana", () => {
	const item = (
		isoDia: string,
		h: string,
		hFim: string,
		over: Partial<ItemDaSemana> = {},
	): ItemDaSemana => ({
		id: `${isoDia}-${h}`,
		tipo: "atendimento",
		startsAt: instanteLocal(isoDia, h),
		endsAt: instanteLocal(isoDia, hFim),
		professionalId: "p1",
		rotulo: "Botox",
		...over,
	});

	it("a semana começa na segunda", () => {
		// 2026-08-21 é sexta.
		expect(segundaDaSemana("2026-08-21")).toBe("2026-08-17");
		expect(segundaDaSemana("2026-08-17")).toBe("2026-08-17");
		// 2026-08-23 é domingo, e pertence à semana que começou dia 17.
		expect(segundaDaSemana("2026-08-23")).toBe("2026-08-17");
	});

	it("sete dias, da segunda ao domingo", () => {
		const g = montarSemana("2026-08-21", []);
		expect(g.dias).toEqual([
			"2026-08-17",
			"2026-08-18",
			"2026-08-19",
			"2026-08-20",
			"2026-08-21",
			"2026-08-22",
			"2026-08-23",
		]);
	});

	it("posiciona por coluna e minuto", () => {
		const g = montarSemana("2026-08-21", [item("2026-08-19", "14:00", "15:00")]);
		const p = g.posicoes[0];
		expect(p?.coluna).toBe(2); // quarta
		expect(p?.duracaoMin).toBe(60);
		expect(p?.deslocamentoMin).toBe((14 - g.primeiraHora) * 60);
	});

	it("ordena por dia e depois por hora", () => {
		const g = montarSemana("2026-08-21", [
			item("2026-08-19", "16:00", "17:00"),
			item("2026-08-17", "09:00", "10:00"),
			item("2026-08-19", "08:00", "09:00"),
		]);
		expect(g.posicoes.map((p) => p.item.id)).toEqual([
			"2026-08-17-09:00",
			"2026-08-19-08:00",
			"2026-08-19-16:00",
		]);
	});

	it("item de outra semana é ignorado", () => {
		expect(montarSemana("2026-08-21", [item("2026-09-01", "10:00", "11:00")]).posicoes).toEqual([]);
	});

	it("semana vazia mantém uma faixa útil, em vez de sumir", () => {
		const g = montarSemana("2026-08-21", []);
		expect(g.ultimaHora).toBeGreaterThan(g.primeiraHora);
	});

	it("a grade estica para caber o que começa cedo ou termina tarde", () => {
		const g = montarSemana("2026-08-21", [
			item("2026-08-17", "05:00", "06:00"),
			item("2026-08-18", "22:00", "23:30"),
		]);
		expect(g.primeiraHora).toBeLessThanOrEqual(4);
		expect(g.ultimaHora).toBeGreaterThanOrEqual(24 - 1);
	});

	it("um item de 15 minutos ainda ocupa espaço clicável", () => {
		const g = montarSemana("2026-08-21", [item("2026-08-19", "14:00", "14:05")]);
		expect(g.posicoes[0]?.duracaoMin).toBeGreaterThanOrEqual(15);
	});
});

describe("mês como mapa de ocupação", () => {
	it("a grade tem 42 células e fecha as semanas", () => {
		const m = montarMes(2026, 8, new Map());
		expect(m).toHaveLength(42);
		expect(m.filter((c) => c.doMes)).toHaveLength(31);
	});

	it("começa na segunda", () => {
		// 2026-08-01 é sábado, então a grade abre em 27/07 (segunda).
		expect(montarMes(2026, 8, new Map())[0]?.iso).toBe("2026-07-27");
	});

	it("dia vazio tem intensidade zero", () => {
		const m = montarMes(2026, 8, new Map());
		expect(m.every((c) => c.intensidade === 0)).toBe(true);
	});

	it("a intensidade é relativa ao próprio mês", () => {
		/**
		 * Uma clínica com quatro atendimentos por dia e outra com quarenta
		 * precisam enxergar o mesmo contraste. Escala absoluta faria a primeira
		 * ver um mês inteiro claro e não distinguir nada.
		 */
		const pequena = montarMes(
			2026,
			8,
			new Map([
				["2026-08-03", { atendimentos: 1, vagas: 0 }],
				["2026-08-04", { atendimentos: 4, vagas: 0 }],
			]),
		);
		const grande = montarMes(
			2026,
			8,
			new Map([
				["2026-08-03", { atendimentos: 10, vagas: 0 }],
				["2026-08-04", { atendimentos: 40, vagas: 0 }],
			]),
		);
		const nivel = (m: ReturnType<typeof montarMes>, iso: string) =>
			m.find((c) => c.iso === iso)?.intensidade;

		expect(nivel(pequena, "2026-08-03")).toBe(nivel(grande, "2026-08-03"));
		expect(nivel(pequena, "2026-08-04")).toBe(4);
		expect(nivel(grande, "2026-08-04")).toBe(4);
	});

	it("dia claro é dia com buraco", () => {
		const m = montarMes(
			2026,
			8,
			new Map([
				["2026-08-03", { atendimentos: 20, vagas: 0 }],
				["2026-08-04", { atendimentos: 2, vagas: 3 }],
			]),
		);
		const cheio = m.find((c) => c.iso === "2026-08-03");
		const vazio = m.find((c) => c.iso === "2026-08-04");
		expect((cheio?.intensidade ?? 0) > (vazio?.intensidade ?? 0)).toBe(true);
		expect(vazio?.vagas).toBe(3);
	});

	it("o número fica na célula, para a cor não ser o único portador", () => {
		const m = montarMes(2026, 8, new Map([["2026-08-03", { atendimentos: 7, vagas: 1 }]]));
		expect(m.find((c) => c.iso === "2026-08-03")?.atendimentos).toBe(7);
	});
});
