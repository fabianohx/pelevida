import { describe, expect, it } from "vitest";
import {
	type AgendamentoParaConcluir,
	ANTECEDENCIA_MAXIMA_MIN,
	concluir,
	marcarFalta,
} from "./concluir";

const AGORA = new Date("2026-09-01T17:30:00Z");

const ag = (over: Partial<AgendamentoParaConcluir> = {}): AgendamentoParaConcluir => ({
	id: "ag-1",
	clientId: "cli-1",
	professionalId: "prof-1",
	serviceId: "serv-1",
	startsAt: new Date("2026-09-01T17:00:00Z"),
	status: "confirmed",
	jaConcluido: false,
	...over,
});

describe("marcar como feito", () => {
	it("gera o atendimento que o motor lê", () => {
		const r = concluir(ag(), AGORA);
		expect(r.ok).toBe(true);
		if (!r.ok || "jaEstava" in r) throw new Error("esperava atendimento");
		expect(r.atendimento).toEqual({
			appointmentId: "ag-1",
			clientId: "cli-1",
			professionalId: "prof-1",
			serviceId: "serv-1",
			performedAt: AGORA,
		});
	});

	it("grava o agora, não o horário combinado", () => {
		/**
		 * O motor mede intervalo entre atendimentos reais. Usar o horário da
		 * agenda seria medir a agenda.
		 */
		const r = concluir(ag({ startsAt: new Date("2026-09-01T17:00:00Z") }), AGORA);
		if (!r.ok || "jaEstava" in r) throw new Error("esperava atendimento");
		expect(r.atendimento.performedAt).toEqual(AGORA);
	});

	it("dois toques no botão não viram dois atendimentos", () => {
		/**
		 * Rede de clínica cai, a tela recarrega, o dedo bate de novo. Dois
		 * atendimentos para uma sessão estragam o pacote da cliente e a
		 * contagem do motor.
		 */
		const r = concluir(ag({ jaConcluido: true }), AGORA);
		expect(r.ok).toBe(true);
		expect("jaEstava" in r && r.jaEstava).toBe(true);
	});

	it("agendamento já marcado como atendido também é segundo toque", () => {
		const r = concluir(ag({ status: "attended" }), AGORA);
		expect("jaEstava" in r && r.jaEstava).toBe(true);
	});

	it("cancelado é recusado, e a mensagem diz o que fazer", () => {
		const r = concluir(ag({ status: "cancelled" }), AGORA);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("cancelado");
		expect(r.mensagem).toMatch(/encaixe/);
	});

	it("remarcado é recusado", () => {
		expect(concluir(ag({ status: "rescheduled" }), AGORA).ok).toBe(false);
	});

	it("falta é recusada até ser desfeita", () => {
		const r = concluir(ag({ status: "no_show" }), AGORA);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.mensagem).toMatch(/Desfaça a falta/);
	});

	it("horário de amanhã é recusado", () => {
		/** Toque acidental na agenda de amanhã não pode virar atendimento. */
		const amanha = new Date("2026-09-02T17:00:00Z");
		const r = concluir(ag({ startsAt: amanha }), AGORA);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("cedo_demais");
	});

	it("um pouco antes do horário já vale", () => {
		/** A profissional marca durante o atendimento, não depois. */
		const daquiAPouco = new Date(AGORA.getTime() + (ANTECEDENCIA_MAXIMA_MIN - 1) * 60_000);
		expect(concluir(ag({ startsAt: daquiAPouco }), AGORA).ok).toBe(true);
	});

	it("atrasado sempre vale", () => {
		const ontem = new Date("2026-08-31T17:00:00Z");
		expect(concluir(ag({ startsAt: ontem }), AGORA).ok).toBe(true);
	});
});

describe("marcar falta", () => {
	it("muda a situação e não gera atendimento", () => {
		/**
		 * Falta contada como atendimento inflaria o faturamento e faria o motor
		 * achar que a cliente esteve na clínica.
		 */
		const r = marcarFalta(ag(), AGORA);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.novoStatus).toBe("no_show");
		expect("atendimento" in r).toBe(false);
	});

	it("não dá para faltar depois de ter sido atendida", () => {
		expect(marcarFalta(ag({ jaConcluido: true }), AGORA).ok).toBe(false);
	});

	it("antes de o horário começar, não é falta ainda", () => {
		const daquiAPouco = new Date(AGORA.getTime() + 10 * 60_000);
		const r = marcarFalta(ag({ startsAt: daquiAPouco }), AGORA);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("cedo_demais");
	});

	it("cancelado não vira falta", () => {
		expect(marcarFalta(ag({ status: "cancelled" }), AGORA).ok).toBe(false);
	});
});
