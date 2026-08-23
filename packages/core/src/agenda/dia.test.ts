import { describe, expect, it } from "vitest";
import { instanteLocal } from "./booking";
import {
	agruparPorPeriodo,
	fraseDaVaga,
	type LinhaDaAgenda,
	type LinhaDeVaga,
	periodoDe,
	resumirDia,
	situacaoNaTela,
} from "./dia";

const atendimento = (h: string, over: Partial<LinhaDaAgenda> = {}): LinhaDaAgenda =>
	({
		tipo: "atendimento",
		id: `a-${h}`,
		startsAt: instanteLocal("2026-08-21", h),
		endsAt: instanteLocal("2026-08-21", h),
		cliente: "Maria",
		servico: "Botox",
		profissional: "Ludmilla",
		status: "scheduled",
		...over,
	}) as LinhaDaAgenda;

describe("períodos", () => {
	it.each([
		["07:59", "manha"],
		["08:00", "manha"],
		["11:59", "manha"],
		["12:00", "tarde"],
		["17:59", "tarde"],
		["18:00", "noite"],
		["23:00", "noite"],
	])("%s cai em %s", (h, esperado) => {
		expect(periodoDe(instanteLocal("2026-08-21", h))).toBe(esperado);
	});

	it("o período é lido no fuso da clínica, não em UTC", () => {
		// 22:00 em São Paulo é 01:00 UTC do dia seguinte. Em UTC seria "manhã".
		expect(periodoDe(instanteLocal("2026-08-21", "22:00"))).toBe("noite");
	});
});

describe("agrupamento do dia", () => {
	it("agrupa e ordena por hora dentro de cada período", () => {
		const g = agruparPorPeriodo([
			atendimento("16:00"),
			atendimento("08:00"),
			atendimento("19:00"),
			atendimento("10:30"),
		]);
		expect(g.map((x) => x.rotulo)).toEqual(["Manhã", "Tarde", "Noite"]);
		expect(g[0]?.linhas.map((l) => l.id)).toEqual(["a-08:00", "a-10:30"]);
	});

	it("período vazio não vira cabeçalho solto", () => {
		// Uma agenda só de manhã não mostra "Tarde" e "Noite" em branco.
		const g = agruparPorPeriodo([atendimento("09:00")]);
		expect(g).toHaveLength(1);
		expect(g[0]?.rotulo).toBe("Manhã");
	});

	it("dia vazio não vira nada", () => {
		expect(agruparPorPeriodo([])).toEqual([]);
	});
});

describe("resumo do dia", () => {
	it("conta atendimento, vaga e falta como o mockup", () => {
		const linhas: LinhaDaAgenda[] = [
			...Array.from({ length: 9 }, (_, i) => atendimento(`0${i}:00`.slice(-5))),
			{
				tipo: "vaga",
				id: "v1",
				startsAt: instanteLocal("2026-08-21", "14:00"),
				endsAt: instanteLocal("2026-08-21", "15:00"),
				profissional: "Tainá",
				canceladaPor: "Sônia",
				avisadas: 3,
				avisadasAs: "08:12",
				naListaDeEspera: 3,
			},
			atendimento("11:30", { status: "no_show" }),
		];
		expect(resumirDia(linhas).frase).toBe("9 atendimentos · 1 vaga aberta · 1 falta");
	});

	it("falta não conta como atendimento", () => {
		const r = resumirDia([atendimento("09:00", { status: "no_show" })]);
		expect(r.atendimentos).toBe(0);
		expect(r.faltas).toBe(1);
	});

	it("cancelado não conta como atendimento", () => {
		expect(resumirDia([atendimento("09:00", { status: "cancelled" })]).atendimentos).toBe(0);
	});

	it("singular e plural em português, sem parênteses", () => {
		expect(resumirDia([atendimento("09:00")]).frase).toBe("1 atendimento");
		expect(resumirDia([atendimento("09:00"), atendimento("10:00")]).frase).toBe("2 atendimentos");
	});

	it("sem vaga e sem falta, a frase não carrega zeros", () => {
		// "9 atendimentos · 0 vagas · 0 faltas" é ruído.
		expect(resumirDia([atendimento("09:00")]).frase).not.toMatch(/0 /);
	});
});

describe("a frase da vaga aberta", () => {
	const base: LinhaDeVaga = {
		tipo: "vaga",
		id: "v1",
		startsAt: instanteLocal("2026-08-21", "14:00"),
		endsAt: instanteLocal("2026-08-21", "15:00"),
		profissional: "Tainá",
		canceladaPor: "Sônia",
		avisadas: 3,
		avisadasAs: "08:12",
		naListaDeEspera: 3,
	};

	it("diz o que o sistema já fez, com hora", () => {
		/**
		 * "3 pessoas avisadas às 08:12" é informação. "Há 3 pessoas na lista de
		 * espera" seria tarefa — e tarefa numa tela de agenda é tarefa que
		 * ninguém faz.
		 */
		expect(fraseDaVaga(base)).toBe(
			"Vaga aberta pelo cancelamento de Sônia. 3 pessoas da lista de espera avisadas às 08:12.",
		);
	});

	it("uma pessoa só concorda em gênero e número", () => {
		expect(fraseDaVaga({ ...base, avisadas: 1 })).toMatch(/1 pessoa da lista de espera avisada às/);
	});

	it("ninguém avisado ainda mostra quantos esperam", () => {
		expect(fraseDaVaga({ ...base, avisadas: 0, avisadasAs: null })).toMatch(
			/3 pessoas esperam por este horário/,
		);
	});

	it("lista de espera vazia diz isso, em vez de ficar em branco", () => {
		expect(fraseDaVaga({ ...base, avisadas: 0, avisadasAs: null, naListaDeEspera: 0 })).toMatch(
			/Ninguém na lista de espera/,
		);
	});

	it("vaga sem cancelamento não inventa culpado", () => {
		expect(fraseDaVaga({ ...base, canceladaPor: null })).toMatch(/^Vaga aberta na agenda\./);
	});
});

describe("situação na tela", () => {
	it.each([
		["scheduled", "Marcada"],
		["confirmed", "Confirmada"],
		["attended", "Atendida"],
		["no_show", "Faltou"],
		["cancelled", "Cancelada"],
		["rescheduled", "Remarcada"],
	])("%s vira %s", (status, esperado) => {
		expect(situacaoNaTela(status)).toBe(esperado);
	});

	it("status desconhecido não vira string crua na tela", () => {
		expect(situacaoNaTela("inventado")).toBe("Marcada");
	});
});
