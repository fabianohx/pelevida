/**
 * O que fazer com o espelho de um atendimento no calendário externo.
 *
 * Função pura sobre estado, e não uma sequência de `if` espalhada pelo código
 * que grava. É o que torna "criar, mover e cancelar produzem exatamente um
 * create, um update e um delete" uma afirmação testável em vez de uma
 * esperança.
 */

export type StatusDoAtendimento =
	| "scheduled"
	| "confirmed"
	| "attended"
	| "no_show"
	| "cancelled"
	| "rescheduled";

export interface EstadoParaSincronizar {
	status: StatusDoAtendimento;
	startsAt: Date;
	endsAt: Date;
	/** Nulo = nunca foi espelhado. */
	externalEventId: string | null;
	/** Quando o espelho foi gravado pela última vez. Nulo = nunca. */
	externalSyncedAt: Date | null;
	/** Quando o atendimento mudou pela última vez aqui. */
	updatedAt: Date;
}

export type AcaoDeSincronizacao =
	| { acao: "criar" }
	| { acao: "atualizar"; externalEventId: string }
	| { acao: "remover"; externalEventId: string }
	| { acao: "nada"; motivo: MotivoDeNadaFazer };

export type MotivoDeNadaFazer =
	| "ja_em_dia"
	| "cancelado_e_nunca_espelhado"
	| "calendario_desconectado";

/** Cancelado e remarcado somem do calendário: o horário voltou a existir. */
const SOME_DO_CALENDARIO = new Set<StatusDoAtendimento>(["cancelled", "rescheduled"]);

export function planejarSincronizacao(
	e: EstadoParaSincronizar,
	opts: { calendarioConectado: boolean },
): AcaoDeSincronizacao {
	/**
	 * Desconectado não é erro nem fila: é ausência de destino. Empilhar
	 * pendência para um calendário que a pessoa desligou de propósito produz
	 * uma avalanche no dia em que ela reconectar.
	 */
	if (!opts.calendarioConectado) return { acao: "nada", motivo: "calendario_desconectado" };

	if (SOME_DO_CALENDARIO.has(e.status)) {
		return e.externalEventId
			? { acao: "remover", externalEventId: e.externalEventId }
			: { acao: "nada", motivo: "cancelado_e_nunca_espelhado" };
	}

	if (!e.externalEventId) return { acao: "criar" };

	/**
	 * O que decide atualizar é **o atendimento ter mudado depois do último
	 * espelhamento**, não o conteúdo parecer diferente. Comparar campo a campo
	 * exigiria buscar o evento no Google a cada execução — uma chamada de rede
	 * por atendimento, toda noite, para quase sempre descobrir que nada mudou.
	 */
	const precisa = e.externalSyncedAt === null || e.updatedAt > e.externalSyncedAt;
	return precisa
		? { acao: "atualizar", externalEventId: e.externalEventId }
		: { acao: "nada", motivo: "ja_em_dia" };
}

/**
 * O título que vai para o calendário externo.
 *
 * **Nunca o nome do procedimento.** O calendário do profissional sincroniza com
 * o celular dele, aparece em notificação, e às vezes é compartilhado. O que a
 * clínica sabe sobre o tratamento de alguém não atravessa essa fronteira.
 *
 * O primeiro nome basta para a pessoa saber quem é, e é o que ela já veria na
 * agenda do próprio sistema.
 */
export function tituloDoEspelho(primeiroNomeDaCliente: string): string {
	// `"".split()` devolve string vazia, não `undefined` — o `??` sozinho
	// deixaria passar "Pelevia · ".
	const nome = primeiroNomeDaCliente.trim().split(/\s+/)[0];
	return `Pelevia · ${nome || "Atendimento"}`;
}

/**
 * Resumo de uma rodada de espelhamento, para o log e para a tela.
 *
 * Contado por ação, e não só "n sincronizados": o critério de aceite é sobre
 * **quantas** operações cada mudança produz, e um total agregado não responde.
 */
export interface ResumoDeSincronizacao {
	criados: number;
	atualizados: number;
	removidos: number;
	semMudanca: number;
	falhas: Array<{ appointmentId: string; motivo: string }>;
}

export function resumoVazio(): ResumoDeSincronizacao {
	return { criados: 0, atualizados: 0, removidos: 0, semMudanca: 0, falhas: [] };
}

// ── conflito ──────────────────────────────────────────────────────────

/**
 * Quando os dois lados mudaram na mesma janela, **o Pelevia vence**.
 *
 * Não é arbitrário nem é preguiça de fazer merge. A agenda do Pelevia é a que
 * tem cliente, serviço, duração e regra de conflito; o evento no Google é um
 * espelho para o celular do profissional. Deixar o espelho vencer significaria
 * um horário mudar no sistema sem cliente nenhuma ser avisada — e sem o
 * `exclude` de sobreposição ter dado palpite.
 *
 * A sobrescrita é **registrada**, porque quem editou no Google vai estranhar a
 * mudança voltar, e a resposta tem que existir antes da pergunta.
 */
export interface ConflitoDeEspelho {
	appointmentId: string;
	externalEventId: string;
	/** O que o Pelevia diz. */
	nosso: { startsAt: Date; endsAt: Date };
	/** O que o Google passou a dizer. */
	deles: { startsAt: Date; endsAt: Date };
	quando: Date;
}

export interface ResolucaoDeConflito {
	vencedor: "pelevia";
	sobrescreveu: boolean;
	/** Em português, para o log de sincronização e para a tela. */
	registro: string;
}

const HORA_BR = new Intl.DateTimeFormat("pt-BR", {
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "America/Sao_Paulo",
});

export function resolverConflito(c: ConflitoDeEspelho): ResolucaoDeConflito {
	const mesmoHorario =
		c.nosso.startsAt.getTime() === c.deles.startsAt.getTime() &&
		c.nosso.endsAt.getTime() === c.deles.endsAt.getTime();

	if (mesmoHorario) {
		return { vencedor: "pelevia", sobrescreveu: false, registro: "Sem divergência." };
	}

	return {
		vencedor: "pelevia",
		sobrescreveu: true,
		registro:
			`O evento foi editado no Google para ${HORA_BR.format(c.deles.startsAt)} e voltou para ` +
			`${HORA_BR.format(c.nosso.startsAt)}, que é o horário marcado aqui. ` +
			"Para mudar de verdade, altere pelo Pelevia — é o lado que avisa a cliente.",
	};
}

/** A frase que aparece na tela de sincronização. Regra em código não é regra visível. */
export const REGRA_DE_CONFLITO =
	"Editar o evento no Google não muda o atendimento: na próxima sincronização ele volta ao " +
	"horário marcado aqui. O Pelevia é o lado que avisa a cliente, então é o lado que manda.";
