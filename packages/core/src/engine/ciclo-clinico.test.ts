import { describe, expect, it } from "vitest";
import {
	ANTECEDENCIA_MAX_DIAS,
	avaliarCiclo,
	cicloDoServico,
	SEMENTE,
	type UltimoAtendimento,
	varrerCiclos,
	varrerLembretesSemanais,
} from "./ciclo-clinico";

const HOJE = "2026-09-01";

function recuar(dias: number): string {
	const d = new Date(`${HOJE}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - dias);
	return d.toISOString().slice(0, 10);
}

const atendimento = (
	servico: string,
	diasAtras: number,
	over: Partial<UltimoAtendimento> = {},
): UltimoAtendimento => ({
	clientId: `c-${servico}`,
	serviceId: `s-${servico}`,
	servico,
	dia: recuar(diasAtras),
	ciclo: cicloDoServico(servico),
	...over,
});

describe("a semente vem da tabela de pesquisa", () => {
	it("toxina são 90 dias, de literatura", () => {
		const c = cicloDoServico("Toxina Botulínica");
		expect(c.intervaloDias).toBe(90);
		expect(c.fonte).toBe("clinical");
	});

	it("preenchimento são 120 dias", () => {
		expect(cicloDoServico("Preenchimento labial").intervaloDias).toBe(120);
	});

	it("radiofrequência é prática de mercado, e a tela precisa dizer isso", () => {
		/**
		 * A literatura fala de protocolo por aparelho, não de ciclo. Mostrar como
		 * se fosse clínico convida a profissional a discutir o número errado.
		 */
		const c = cicloDoServico("Radiofrequência facial");
		expect(c.fonte).toBe("market");
	});

	it("serviço desconhecido não ganha ciclo inventado", () => {
		const c = cicloDoServico("Consulta de avaliação");
		expect(c.intervaloDias).toBeNull();
		expect(c.comportamento).toBe("none");
	});

	it("o nome casa por palavra, porque a clínica escreve de dez jeitos", () => {
		for (const n of ["BOTOX", "Toxina botulinica - full face", "Dysport 100U"]) {
			expect(cicloDoServico(n).intervaloDias).toBe(90);
		}
	});
});

describe("a sobrescrita da clínica ganha", () => {
	it("intervalo próprio vira fonte 'clinic'", () => {
		const c = cicloDoServico("Toxina", { intervaloDias: 150, definidoPelaClinica: true });
		expect(c.intervaloDias).toBe(150);
		expect(c.fonte).toBe("clinic");
	});

	it("a clínica pode desligar o ciclo de um serviço que tem semente", () => {
		/** Semente que não se desliga vira convite indevido toda semana. */
		const c = cicloDoServico("Toxina", { intervaloDias: null, definidoPelaClinica: true });
		expect(c.intervaloDias).toBeNull();
		expect(c.comportamento).toBe("none");
	});

	it("sobrescrita não marcada como da clínica não vale", () => {
		const c = cicloDoServico("Toxina", { intervaloDias: 999, definidoPelaClinica: false });
		expect(c.intervaloDias).toBe(90);
	});
});

describe("o disparo é antes, não depois", () => {
	it("dentro da janela de 15 dias, dispara", () => {
		const r = avaliarCiclo(atendimento("Toxina", 90 - 12), HOJE);
		expect(r.situacao).toBe("na_janela");
		expect(r.diasAteVencer).toBe(12);
	});

	it("no limite da janela, ainda dispara", () => {
		const r = avaliarCiclo(atendimento("Toxina", 90 - ANTECEDENCIA_MAX_DIAS), HOJE);
		expect(r.situacao).toBe("na_janela");
	});

	it("um dia antes da janela, ainda é cedo", () => {
		const r = avaliarCiclo(atendimento("Toxina", 90 - ANTECEDENCIA_MAX_DIAS - 1), HOJE);
		expect(r.situacao).toBe("cedo");
	});

	it("passou do ciclo entra como vencido", () => {
		/**
		 * Quem passou é quem mais precisa ser chamada. Deixá-la de fora porque
		 * "perdemos a janela" é perder a cliente para não admitir o atraso.
		 */
		const r = avaliarCiclo(atendimento("Toxina", 110), HOJE);
		expect(r.situacao).toBe("vencido");
		expect(r.diasAteVencer).toBe(-20);
		expect(r.explicacao).toMatch(/20 dias de atraso/);
	});

	it("a explicação mostra a conta", () => {
		const r = avaliarCiclo(atendimento("Toxina", 80), HOJE);
		expect(r.explicacao).toMatch(/foi há 80 dias e o ciclo é de 90/);
		expect(r.explicacao).toMatch(/fecha em 10 dias/);
	});
});

describe("GLP-1 é lembrete, não reagendamento", () => {
	it("nunca entra na fila de reagendamento", () => {
		/**
		 * A cliente aplica em casa, toda semana. Convidá-la a "voltar à clínica"
		 * é convidá-la a fazer o que ela já faz sozinha — e é assim que uma
		 * automação bem-intencionada vira bloqueio no WhatsApp.
		 */
		const fila = varrerCiclos([atendimento("Semaglutida", 30)], HOJE);
		expect(fila).toEqual([]);
	});

	it("entra na fila de lembrete semanal quando a semana fecha", () => {
		const lembretes = varrerLembretesSemanais([atendimento("Ozempic", 8)], HOJE);
		expect(lembretes).toHaveLength(1);
		expect(lembretes[0]?.explicacao).toMatch(/Lembrete de aplicação/);
	});

	it("no meio da semana não lembra nada", () => {
		expect(varrerLembretesSemanais([atendimento("Ozempic", 3)], HOJE)).toEqual([]);
	});

	it("o texto do GLP-1 não fala em voltar à clínica", () => {
		const r = avaliarCiclo(atendimento("Tirzepatida", 8), HOJE);
		expect(r.explicacao).not.toMatch(/volt|marcar|agendar|clínica/i);
	});
});

describe("a varredura", () => {
	const lista: UltimoAtendimento[] = [
		atendimento("Toxina", 120, { clientId: "muito-atrasada" }),
		atendimento("Preenchimento", 115, { clientId: "na-janela" }),
		atendimento("Toxina", 10, { clientId: "cedo" }),
		atendimento("Consulta de avaliação", 400, { clientId: "sem-ciclo" }),
		atendimento("Semaglutida", 30, { clientId: "glp" }),
	];

	it("traz só quem está na janela ou atrasada", () => {
		const fila = varrerCiclos(lista, HOJE);
		expect(fila.map((r) => r.clientId)).toEqual(["muito-atrasada", "na-janela"]);
	});

	it("a mais atrasada vem primeiro", () => {
		/** É quem está mais perto de sumir. */
		const fila = varrerCiclos(lista, HOJE);
		expect(fila[0]?.diasAteVencer).toBeLessThan(fila[1]?.diasAteVencer as number);
	});

	it("serviço sem ciclo não entra", () => {
		expect(varrerCiclos(lista, HOJE).map((r) => r.clientId)).not.toContain("sem-ciclo");
	});

	it("cada serviço da semente tem comportamento e fonte declarados", () => {
		/**
		 * Um serviço com ciclo e sem comportamento sairia da varredura em
		 * silêncio — o pior modo de falha do motor, porque não há erro para ver.
		 */
		for (const s of SEMENTE) {
			expect(s.ciclo.comportamento).toBeTruthy();
			expect(s.ciclo.fonte).toBeTruthy();
			expect(s.ciclo.intervaloDias).toBeGreaterThan(0);
		}
	});
});
