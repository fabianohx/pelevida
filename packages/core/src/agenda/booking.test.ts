import { describe, expect, it } from "vitest";
import {
	type BloqueioExterno,
	type CompromissoExistente,
	type ContextoDaAgenda,
	conflitosDe,
	dia,
	FUSO_PADRAO,
	fimDe,
	hora,
	instanteLocal,
	podeReservar,
	seSobrepoe,
} from "./booking";

const AGORA = instanteLocal("2026-08-20", "09:00");

const compromisso = (
	over: Partial<CompromissoExistente> & { startsAt: Date; endsAt: Date },
): CompromissoExistente => ({
	id: "a1",
	professionalId: "prof-1",
	status: "scheduled",
	...over,
});

const ctx = (over: Partial<ContextoDaAgenda> = {}): ContextoDaAgenda => ({
	agora: AGORA,
	compromissos: [],
	bloqueios: [],
	...over,
});

describe("sobreposição é meio-aberta", () => {
	it("um termina às 15h e o outro começa às 15h: não conflita", () => {
		/**
		 * Fechar o intervalo dos dois lados criaria conflito falso em toda
		 * agenda cheia — e a recepção aprenderia a ignorar o aviso.
		 */
		const a = {
			startsAt: instanteLocal("2026-08-25", "14:00"),
			endsAt: instanteLocal("2026-08-25", "15:00"),
		};
		const b = {
			startsAt: instanteLocal("2026-08-25", "15:00"),
			endsAt: instanteLocal("2026-08-25", "16:00"),
		};
		expect(seSobrepoe(a, b)).toBe(false);
	});

	it("um minuto de encavalamento já conflita", () => {
		const a = {
			startsAt: instanteLocal("2026-08-25", "14:00"),
			endsAt: instanteLocal("2026-08-25", "15:01"),
		};
		const b = {
			startsAt: instanteLocal("2026-08-25", "15:00"),
			endsAt: instanteLocal("2026-08-25", "16:00"),
		};
		expect(seSobrepoe(a, b)).toBe(true);
	});

	it("um dentro do outro conflita nos dois sentidos", () => {
		const fora = {
			startsAt: instanteLocal("2026-08-25", "14:00"),
			endsAt: instanteLocal("2026-08-25", "17:00"),
		};
		const dentro = {
			startsAt: instanteLocal("2026-08-25", "15:00"),
			endsAt: instanteLocal("2026-08-25", "16:00"),
		};
		expect(seSobrepoe(fora, dentro)).toBe(true);
		expect(seSobrepoe(dentro, fora)).toBe(true);
	});
});

describe("dupla marcação é recusada no domínio", () => {
	const pedido = {
		professionalId: "prof-1",
		startsAt: instanteLocal("2026-08-25", "14:00"),
		durationMinutes: 60,
	};

	it("o mesmo profissional no mesmo horário é recusado", () => {
		// A regra existe aqui e no banco. Esta dá a mensagem; a do banco resolve
		// a corrida entre duas recepcionistas marcando ao mesmo tempo.
		const c = ctx({
			compromissos: [
				compromisso({
					startsAt: instanteLocal("2026-08-25", "14:30"),
					endsAt: instanteLocal("2026-08-25", "15:30"),
				}),
			],
		});
		const conflitos = conflitosDe(pedido, c);
		expect(conflitos).toHaveLength(1);
		expect(conflitos[0]?.motivo).toBe("profissional_ocupado");
		expect(conflitos[0]?.explicacao).toMatch(/14:30.*15:30/);
	});

	it("outro profissional no mesmo horário passa", () => {
		const c = ctx({
			compromissos: [
				compromisso({
					professionalId: "prof-2",
					startsAt: instanteLocal("2026-08-25", "14:00"),
					endsAt: instanteLocal("2026-08-25", "15:00"),
				}),
			],
		});
		expect(podeReservar(pedido, c)).toBe(true);
	});

	it.each(["cancelled", "rescheduled"] as const)("status %s devolve o horário", (status) => {
		const c = ctx({
			compromissos: [
				compromisso({
					status,
					startsAt: instanteLocal("2026-08-25", "14:00"),
					endsAt: instanteLocal("2026-08-25", "15:00"),
				}),
			],
		});
		expect(podeReservar(pedido, c)).toBe(true);
	});

	it.each(["scheduled", "confirmed", "attended", "no_show"] as const)(
		"status %s continua ocupando",
		(status) => {
			// `no_show` ocupa: o profissional ficou parado esperando, e o horário
			// não voltou a existir depois do fato.
			const c = ctx({
				compromissos: [
					compromisso({
						status,
						startsAt: instanteLocal("2026-08-25", "14:00"),
						endsAt: instanteLocal("2026-08-25", "15:00"),
					}),
				],
			});
			expect(podeReservar(pedido, c)).toBe(false);
		},
	);

	it("remarcar o próprio compromisso não conflita consigo mesmo", () => {
		const c = ctx({
			compromissos: [
				compromisso({
					id: "esse",
					startsAt: instanteLocal("2026-08-25", "14:00"),
					endsAt: instanteLocal("2026-08-25", "15:00"),
				}),
			],
		});
		expect(podeReservar({ ...pedido, ignorarAppointmentId: "esse" }, c)).toBe(true);
	});
});

describe("bloqueio vindo do Google", () => {
	const bloqueio: BloqueioExterno = {
		id: "b1",
		professionalId: "prof-1",
		startsAt: instanteLocal("2026-08-25", "14:00"),
		endsAt: instanteLocal("2026-08-25", "15:00"),
	};

	it("bloqueia o horário", () => {
		const conflitos = conflitosDe(
			{
				professionalId: "prof-1",
				startsAt: instanteLocal("2026-08-25", "14:30"),
				durationMinutes: 30,
			},
			ctx({ bloqueios: [bloqueio] }),
		);
		expect(conflitos[0]?.motivo).toBe("bloqueio_externo");
	});

	it("a explicação não vaza o título do compromisso pessoal", () => {
		// "Consulta médica" na agenda pessoal de alguém não é assunto da clínica.
		const conflitos = conflitosDe(
			{
				professionalId: "prof-1",
				startsAt: instanteLocal("2026-08-25", "14:30"),
				durationMinutes: 30,
			},
			ctx({ bloqueios: [bloqueio] }),
		);
		expect(conflitos[0]?.explicacao).toMatch(/agenda pessoal/);
		expect(conflitos[0]?.explicacao).not.toMatch(/título|title/i);
	});

	it("bloqueio de outro profissional não atrapalha", () => {
		expect(
			podeReservar(
				{
					professionalId: "prof-2",
					startsAt: instanteLocal("2026-08-25", "14:00"),
					durationMinutes: 60,
				},
				ctx({ bloqueios: [bloqueio] }),
			),
		).toBe(true);
	});
});

describe("conflitos são devolvidos todos de uma vez", () => {
	it("horário ocupado E bloqueado dá dois motivos", () => {
		/**
		 * Devolver só o primeiro faria a recepção corrigir, tentar de novo, e
		 * descobrir o segundo. Três idas e voltas para marcar um horário é como
		 * um sistema perde quem está de pé no balcão.
		 */
		const janela = {
			startsAt: instanteLocal("2026-08-25", "14:00"),
			endsAt: instanteLocal("2026-08-25", "15:00"),
		};
		const conflitos = conflitosDe(
			{ professionalId: "prof-1", startsAt: janela.startsAt, durationMinutes: 60 },
			ctx({
				compromissos: [compromisso(janela)],
				bloqueios: [{ id: "b1", professionalId: "prof-1", ...janela }],
			}),
		);
		expect(conflitos.map((c) => c.motivo).sort()).toEqual([
			"bloqueio_externo",
			"profissional_ocupado",
		]);
	});
});

describe("validações básicas", () => {
	it("duração zero ou negativa é recusada, e nada mais é checado", () => {
		for (const d of [0, -30, Number.NaN]) {
			const c = conflitosDe(
				{ professionalId: "p", startsAt: instanteLocal("2026-08-25", "14:00"), durationMinutes: d },
				ctx(),
			);
			expect(c).toHaveLength(1);
			expect(c[0]?.motivo).toBe("duracao_invalida");
		}
	});

	it("horário no passado é recusado", () => {
		const c = conflitosDe(
			{ professionalId: "p", startsAt: instanteLocal("2026-08-19", "14:00"), durationMinutes: 60 },
			ctx(),
		);
		expect(c[0]?.motivo).toBe("no_passado");
		expect(c[0]?.explicacao).toBe("Esse horário já passou.");
	});

	it("fimDe soma a duração", () => {
		expect(
			fimDe({
				professionalId: "p",
				startsAt: instanteLocal("2026-08-25", "14:00"),
				durationMinutes: 90,
			}),
		).toEqual(instanteLocal("2026-08-25", "15:30"));
	});
});

describe("expediente", () => {
	const expediente = { porDiaDaSemana: { 2: [{ inicio: "09:00", fim: "18:00" }] } };

	it("dentro do expediente passa", () => {
		// 2026-08-25 é uma terça.
		expect(
			podeReservar(
				{
					professionalId: "p",
					startsAt: instanteLocal("2026-08-25", "14:00"),
					durationMinutes: 60,
				},
				ctx({ expediente }),
			),
		).toBe(true);
	});

	it("atendimento que termina exatamente no fim do expediente cabe", () => {
		expect(
			podeReservar(
				{
					professionalId: "p",
					startsAt: instanteLocal("2026-08-25", "17:00"),
					durationMinutes: 60,
				},
				ctx({ expediente }),
			),
		).toBe(true);
	});

	it("atendimento que passa do fim é recusado", () => {
		const c = conflitosDe(
			{ professionalId: "p", startsAt: instanteLocal("2026-08-25", "17:30"), durationMinutes: 60 },
			ctx({ expediente }),
		);
		expect(c[0]?.motivo).toBe("fora_do_expediente");
	});

	it("dia sem expediente é recusado", () => {
		// 2026-08-23 é domingo, e o mapa não tem o dia 0.
		const c = conflitosDe(
			{ professionalId: "p", startsAt: instanteLocal("2026-08-23", "14:00"), durationMinutes: 60 },
			ctx({ expediente }),
		);
		expect(c[0]?.motivo).toBe("fora_do_expediente");
	});
});

describe("fuso horário", () => {
	it("14:30 em São Paulo é um instante, e volta 14:30", () => {
		const i = instanteLocal("2026-08-25", "14:30");
		expect(hora(i)).toBe("14:30");
		expect(dia(i)).toBe("2026-08-25");
	});

	it("guarda em UTC e lê no fuso da clínica", () => {
		// O Brasil está em UTC-3 desde o fim do horário de verão em 2019.
		expect(instanteLocal("2026-08-25", "14:30").toISOString()).toBe("2026-08-25T17:30:00.000Z");
	});

	/**
	 * O Brasil **acabou** com o horário de verão em 2019 (Decreto 9.772/2019),
	 * então hoje não há salto. Estes testes existem porque o risco é o
	 * contrário do óbvio: se o DST voltar, o `date-fns-tz` acompanha a base
	 * IANA e um horário marcado não pode andar sozinho. Hoje eles provam que
	 * não há salto; se a lei mudar, provam que continua não havendo.
	 */
	it("14:00 é 14:00 em outubro e em fevereiro, sem salto", () => {
		expect(hora(instanteLocal("2026-10-20", "14:00"))).toBe("14:00");
		expect(hora(instanteLocal("2027-02-20", "14:00"))).toBe("14:00");
	});

	it("uma hora de duração é uma hora, na antiga virada de DST", () => {
		// Terceiro domingo de outubro era quando o relógio adiantava.
		const inicio = instanteLocal("2026-10-18", "00:00");
		const fim = fimDe({ professionalId: "p", startsAt: inicio, durationMinutes: 60 });
		expect(fim.getTime() - inicio.getTime()).toBe(60 * 60 * 1000);
		expect(hora(fim)).toBe("01:00");
	});

	it("um fuso diferente muda a leitura, não o instante", () => {
		const i = instanteLocal("2026-08-25", "14:30", FUSO_PADRAO);
		expect(hora(i, "America/Manaus")).toBe("13:30");
		expect(hora(i, FUSO_PADRAO)).toBe("14:30");
	});

	it("clínica em Manaus marca no fuso dela", () => {
		const emManaus = instanteLocal("2026-08-25", "14:30", "America/Manaus");
		expect(emManaus.toISOString()).toBe("2026-08-25T18:30:00.000Z");
		expect(hora(emManaus, "America/Manaus")).toBe("14:30");
	});
});
