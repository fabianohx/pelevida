import { describe, expect, it } from "vitest";
import {
	type AtendimentoRecente,
	AVISO_DE_ANIVERSARIO_DIAS,
	aniversariantes,
	buracosNaAgenda,
	type ClienteParaVarredura,
	creditoParado,
	DIAS_ATE_ESFRIAR,
	DIAS_DE_POS_PROCEDIMENTO,
	DIAS_PARA_SUMIR,
	JANELA_PRIMEIRA_VISITA_DIAS,
	planoVencendo,
	posProcedimento,
	primeiraVisitaEmRisco,
	sumidas,
	varrer,
} from "./detectores";

const HOJE = "2026-09-01";

function recuar(dias: number): string {
	const d = new Date(`${HOJE}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - dias);
	return d.toISOString().slice(0, 10);
}
function avancar(dias: number): string {
	return recuar(-dias);
}

const cliente = (over: Partial<ClienteParaVarredura> = {}): ClienteParaVarredura => ({
	clientId: "c1",
	ultimaVisita: recuar(10),
	primeiraVisita: recuar(400),
	visitas: 12,
	valor12mCents: 500_000,
	aniversario: null,
	creditoCents: 0,
	sessoesParadas: 0,
	planoVenceEm: null,
	temAgendamentoFuturo: false,
	...over,
});

describe("sumida", () => {
	it("depois de 90 dias entra", () => {
		const r = sumidas([cliente({ ultimaVisita: recuar(DIAS_PARA_SUMIR + 1) })], HOJE);
		expect(r).toHaveLength(1);
		expect(r[0]?.especie).toBe("lapsed");
	});

	it("exatamente 90 dias ainda não é sumida", () => {
		/** O corte é o mesmo do modelo comportamental — dois números deixariam
		 * uma faixa em que ninguém fala com a cliente. */
		expect(sumidas([cliente({ ultimaVisita: recuar(DIAS_PARA_SUMIR) })], HOJE)).toEqual([]);
	});

	it("depois de um ano vira lista fria e sai da varredura", () => {
		expect(sumidas([cliente({ ultimaVisita: recuar(DIAS_ATE_ESFRIAR + 1) })], HOJE)).toEqual([]);
	});

	it("quem nunca veio não é sumida", () => {
		expect(sumidas([cliente({ ultimaVisita: null })], HOJE)).toEqual([]);
	});

	it("a explicação mostra a conta", () => {
		const r = sumidas([cliente({ ultimaVisita: recuar(120), valor12mCents: 350_000 })], HOJE);
		expect(r[0]?.explicacao).toMatch(/120 dias/);
		expect(r[0]?.explicacao).toMatch(/3\.500,00/);
	});
});

describe("primeira visita em risco", () => {
	it("dispara DENTRO da janela de 30 dias", () => {
		/**
		 * O critério é explícito porque a implementação óbvia — "passou de trinta
		 * dias" — dispara justamente quando já é tarde.
		 */
		const r = primeiraVisitaEmRisco([cliente({ visitas: 1, primeiraVisita: recuar(20) })], HOJE);
		expect(r).toHaveLength(1);
	});

	it("no limite da janela ainda dispara", () => {
		const r = primeiraVisitaEmRisco(
			[cliente({ visitas: 1, primeiraVisita: recuar(JANELA_PRIMEIRA_VISITA_DIAS) })],
			HOJE,
		);
		expect(r).toHaveLength(1);
	});

	it("depois da janela não dispara mais", () => {
		const r = primeiraVisitaEmRisco(
			[cliente({ visitas: 1, primeiraVisita: recuar(JANELA_PRIMEIRA_VISITA_DIAS + 1) })],
			HOJE,
		);
		expect(r).toEqual([]);
	});

	it("quem já voltou não está em risco de primeira visita", () => {
		expect(
			primeiraVisitaEmRisco([cliente({ visitas: 2, primeiraVisita: recuar(20) })], HOJE),
		).toEqual([]);
	});

	it("quem já tem horário marcado não recebe cobrança", () => {
		expect(
			primeiraVisitaEmRisco(
				[cliente({ visitas: 1, primeiraVisita: recuar(20), temAgendamentoFuturo: true })],
				HOJE,
			),
		).toEqual([]);
	});
});

describe("dinheiro parado", () => {
	it("crédito parado há 45 dias entra", () => {
		const r = creditoParado([cliente({ creditoCents: 40_000, ultimaVisita: recuar(50) })], HOJE);
		expect(r[0]?.valorCents).toBe(40_000);
		expect(r[0]?.explicacao).toMatch(/R\$\s?400,00 de crédito/);
	});

	it("cliente que veio ontem não é lembrada do crédito", () => {
		/** É a oportunidade que mais irrita se mandada cedo. */
		expect(
			creditoParado([cliente({ creditoCents: 40_000, ultimaVisita: recuar(2) })], HOJE),
		).toEqual([]);
	});

	it("sessão de pacote parada conta junto", () => {
		const r = creditoParado(
			[cliente({ sessoesParadas: 4, creditoCents: 0, ultimaVisita: recuar(60) })],
			HOJE,
		);
		expect(r[0]?.explicacao).toMatch(/4 sessões de pacote/);
	});

	it("o valor é o crédito, não o histórico", () => {
		/** É o que está de fato parado. */
		const r = creditoParado(
			[cliente({ creditoCents: 10_000, valor12mCents: 900_000, ultimaVisita: recuar(60) })],
			HOJE,
		);
		expect(r[0]?.valorCents).toBe(10_000);
	});
});

describe("plano vencendo", () => {
	it("dentro de 20 dias entra", () => {
		expect(planoVencendo([cliente({ planoVenceEm: avancar(15) })], HOJE)).toHaveLength(1);
	});

	it("vence hoje é dito assim", () => {
		const r = planoVencendo([cliente({ planoVenceEm: HOJE })], HOJE);
		expect(r[0]?.explicacao).toBe("O plano vence hoje.");
	});

	it("já vencido não entra: é outra conversa", () => {
		expect(planoVencendo([cliente({ planoVenceEm: recuar(1) })], HOJE)).toEqual([]);
	});
});

describe("aniversário", () => {
	it("entra na semana anterior", () => {
		const r = aniversariantes([cliente({ aniversario: "1990-09-05" })], HOJE);
		expect(r).toHaveLength(1);
		expect(r[0]?.explicacao).toMatch(/em 4 dias/);
	});

	it("no dia é dito assim", () => {
		const r = aniversariantes([cliente({ aniversario: "1990-09-01" })], HOJE);
		expect(r[0]?.explicacao).toBe("Faz aniversário hoje.");
	});

	it("fora da janela não entra", () => {
		const fora = avancar(AVISO_DE_ANIVERSARIO_DIAS + 1);
		expect(aniversariantes([cliente({ aniversario: `1990-${fora.slice(5)}` })], HOJE)).toEqual([]);
	});

	it("aniversário no fim do ano é encontrado no ano seguinte", () => {
		/** Em dezembro, o próximo aniversário de janeiro é no ano que vem. */
		const r = aniversariantes([cliente({ aniversario: "1990-01-02" })], "2025-12-30");
		expect(r).toHaveLength(1);
	});

	it("29 de fevereiro não some em ano comum", () => {
		/**
		 * Sem o ajuste, a cliente nascida em ano bissexto sumiria da fila em três
		 * anos de cada quatro.
		 */
		const r = aniversariantes([cliente({ aniversario: "1992-02-29" })], "2026-02-25");
		expect(r).toHaveLength(1);
	});
});

describe("pós-procedimento", () => {
	const recente = (over: Partial<AtendimentoRecente> = {}): AtendimentoRecente => ({
		clientId: "c1",
		servico: "Toxina",
		dia: recuar(DIAS_DE_POS_PROCEDIMENTO),
		pedeAcompanhamento: true,
		...over,
	});

	it("dispara no terceiro dia", () => {
		expect(posProcedimento([recente()], HOJE)).toHaveLength(1);
	});

	it("não dispara antes nem depois", () => {
		expect(posProcedimento([recente({ dia: recuar(1) })], HOJE)).toEqual([]);
		expect(posProcedimento([recente({ dia: recuar(10) })], HOJE)).toEqual([]);
	});

	it("serviço que não pede acompanhamento fica de fora", () => {
		expect(posProcedimento([recente({ pedeAcompanhamento: false })], HOJE)).toEqual([]);
	});

	it("não tem valor, porque não é venda", () => {
		/** Ordenar por dinheiro aqui seria mentir sobre o que a mensagem é. */
		expect(posProcedimento([recente()], HOJE)[0]?.valorCents).toBe(0);
	});
});

describe("buraco na agenda", () => {
	it("mais da metade vaga vira oportunidade", () => {
		const r = buracosNaAgenda([{ dia: HOJE, professionalId: "p1", horasVagas: 6, horasTotais: 8 }]);
		expect(r).toHaveLength(1);
		expect(r[0]?.explicacao).toMatch(/75% da agenda/);
	});

	it("um respiro normal não vira alarme", () => {
		/** Transformar respiro em alarme faz a clínica parar de olhar os alarmes. */
		expect(
			buracosNaAgenda([{ dia: HOJE, professionalId: "p1", horasVagas: 2, horasTotais: 8 }]),
		).toEqual([]);
	});

	it("dia sem expediente não gera divisão por zero", () => {
		expect(
			buracosNaAgenda([{ dia: HOJE, professionalId: "p1", horasVagas: 0, horasTotais: 0 }]),
		).toEqual([]);
	});

	it("é da clínica, não de uma cliente", () => {
		const r = buracosNaAgenda([{ dia: HOJE, professionalId: "p1", horasVagas: 8, horasTotais: 8 }]);
		expect(r[0]?.clientId).toBe("");
	});
});

describe("quem sumiu nunca recebe sinal de risco", () => {
	it("cliente sumida com crédito parado vira reativação, não crédito parado", () => {
		/**
		 * O critério da tarefa. "Senti sua falta esta semana" para quem sumiu em
		 * abril é a mensagem que ensina a bloquear a clínica.
		 */
		const sumida = cliente({
			clientId: "sumida",
			ultimaVisita: recuar(150),
			creditoCents: 40_000,
			planoVenceEm: avancar(10),
		});

		const oportunidades = varrer(
			{ clientes: [sumida], recentes: [], vagas: [], retornosDevidos: [] },
			HOJE,
		);

		const especies = oportunidades.map((o) => o.especie);
		expect(especies).toContain("lapsed");
		expect(especies).not.toContain("idle_credit");
		expect(especies).not.toContain("plan_expiring");
	});

	it("retorno devido de cliente sumida também é suprimido", () => {
		const sumida = cliente({ clientId: "sumida", ultimaVisita: recuar(150) });
		const oportunidades = varrer(
			{
				clientes: [sumida],
				recentes: [],
				vagas: [],
				retornosDevidos: [
					{
						especie: "return_due",
						clientId: "sumida",
						valorCents: 30_000,
						explicacao: "Toxina venceu.",
						validaAte: null,
					},
				],
			},
			HOJE,
		);
		expect(oportunidades.map((o) => o.especie)).not.toContain("return_due");
	});

	it("aniversário continua valendo para quem sumiu", () => {
		/**
		 * Aniversário não é sinal de risco: é uma lembrança, e cabe justamente
		 * com quem está distante.
		 */
		const sumida = cliente({
			clientId: "sumida",
			ultimaVisita: recuar(150),
			aniversario: "1990-09-02",
		});
		const especies = varrer(
			{ clientes: [sumida], recentes: [], vagas: [], retornosDevidos: [] },
			HOJE,
		).map((o) => o.especie);

		expect(especies).toContain("birthday");
	});

	it("cliente presente recebe os sinais normalmente", () => {
		const presente = cliente({
			clientId: "presente",
			ultimaVisita: recuar(50),
			creditoCents: 40_000,
		});
		const especies = varrer(
			{ clientes: [presente], recentes: [], vagas: [], retornosDevidos: [] },
			HOJE,
		).map((o) => o.especie);

		expect(especies).toContain("idle_credit");
	});
});
