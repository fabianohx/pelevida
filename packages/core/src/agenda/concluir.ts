/**
 * "Marcar como feito".
 *
 * É o único botão que escreve no app da profissional, e é o que alimenta o
 * motor: **`attendances` é o que aconteceu**, `appointments` é o que estava
 * combinado. Cliente de pacote tem vários atendimentos contra uma visita só, e
 * é por isso que as duas tabelas não são a mesma.
 */

export type SituacaoDoAgendamento =
	| "scheduled"
	| "confirmed"
	| "attended"
	| "no_show"
	| "cancelled"
	| "rescheduled";

export interface AgendamentoParaConcluir {
	id: string;
	clientId: string;
	professionalId: string;
	serviceId: string;
	startsAt: Date;
	status: SituacaoDoAgendamento;
	/** Se já existe atendimento gravado para este agendamento. */
	jaConcluido: boolean;
}

export type MotivoDeRecusaDeConclusao = "cancelado" | "remarcado" | "faltou" | "cedo_demais";

export interface AtendimentoParaGravar {
	appointmentId: string;
	clientId: string;
	professionalId: string;
	serviceId: string;
	performedAt: Date;
}

export type ResultadoDaConclusao =
	| { ok: true; atendimento: AtendimentoParaGravar }
	/** Já estava feito. Não é erro: é o segundo toque no mesmo botão. */
	| { ok: true; jaEstava: true }
	| { ok: false; motivo: MotivoDeRecusaDeConclusao; mensagem: string };

/**
 * Quanto antes do horário o botão já vale.
 *
 * Existe porque a profissional marca feito **durante** o atendimento, não
 * depois — e porque um toque acidental na agenda de amanhã não pode virar um
 * atendimento que o motor conta como realizado.
 */
export const ANTECEDENCIA_MAXIMA_MIN = 60;

export function concluir(ag: AgendamentoParaConcluir, agora: Date): ResultadoDaConclusao {
	/**
	 * Idempotente antes de tudo. Rede de clínica cai, a tela recarrega e o
	 * dedo bate de novo — e dois atendimentos para uma sessão só estragam o
	 * pacote da cliente e a contagem do motor.
	 */
	if (ag.jaConcluido || ag.status === "attended") return { ok: true, jaEstava: true };

	if (ag.status === "cancelled") {
		return {
			ok: false,
			motivo: "cancelado",
			mensagem: "Esse horário foi cancelado. Se a cliente veio, marque um encaixe.",
		};
	}
	if (ag.status === "rescheduled") {
		return {
			ok: false,
			motivo: "remarcado",
			mensagem: "Esse horário foi remarcado. O atendimento vale na data nova.",
		};
	}
	if (ag.status === "no_show") {
		return {
			ok: false,
			motivo: "faltou",
			mensagem: "Esse horário está marcado como falta. Desfaça a falta antes de concluir.",
		};
	}

	const minutosAte = (ag.startsAt.getTime() - agora.getTime()) / 60_000;
	if (minutosAte > ANTECEDENCIA_MAXIMA_MIN) {
		return {
			ok: false,
			motivo: "cedo_demais",
			mensagem: "Ainda não é hora desse atendimento.",
		};
	}

	return {
		ok: true,
		atendimento: {
			appointmentId: ag.id,
			clientId: ag.clientId,
			professionalId: ag.professionalId,
			serviceId: ag.serviceId,
			/**
			 * O agora, não o horário combinado. O motor mede intervalo entre
			 * atendimentos reais; usar o horário da agenda seria medir a agenda.
			 */
			performedAt: agora,
		},
	};
}

/**
 * Marcar falta.
 *
 * Fica no mesmo arquivo porque é a mesma decisão vista do outro lado, e porque
 * falta **não** é atendimento: não gera linha em `attendances`, só muda a
 * situação. Contá-la como atendimento inflaria o faturamento e faria o motor
 * achar que a cliente esteve na clínica.
 */
export type ResultadoDaFalta =
	| { ok: true; novoStatus: "no_show" }
	| { ok: false; motivo: MotivoDeRecusaDeConclusao; mensagem: string };

export function marcarFalta(ag: AgendamentoParaConcluir, agora: Date): ResultadoDaFalta {
	if (ag.jaConcluido || ag.status === "attended") {
		return {
			ok: false,
			motivo: "faltou",
			mensagem: "Esse atendimento já foi concluído. Não dá para marcar falta depois.",
		};
	}
	if (ag.status === "cancelled" || ag.status === "rescheduled") {
		return {
			ok: false,
			motivo: ag.status === "cancelled" ? "cancelado" : "remarcado",
			mensagem: "Esse horário não está mais valendo.",
		};
	}
	if (agora.getTime() < ag.startsAt.getTime()) {
		return {
			ok: false,
			motivo: "cedo_demais",
			mensagem: "O horário ainda não começou.",
		};
	}
	return { ok: true, novoStatus: "no_show" };
}
