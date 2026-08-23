import { addMinutes } from "date-fns";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";

/**
 * As regras de reserva, sem banco e sem framework.
 *
 * A trava de sobreposição existe **duas vezes**: aqui, testável em
 * milissegundos e capaz de dar uma mensagem em português, e no banco, com
 * `exclude using gist`. A do banco é a que resolve a corrida entre duas
 * recepcionistas marcando o mesmo horário ao mesmo tempo — checagem em código
 * não resolve, porque as duas leem "livre" antes de qualquer uma escrever.
 */

export const FUSO_PADRAO = "America/Sao_Paulo";

/** Um intervalo ocupado na agenda de alguém. */
export interface Intervalo {
	startsAt: Date;
	endsAt: Date;
}

export interface CompromissoExistente extends Intervalo {
	id: string;
	professionalId: string;
	/** Cancelado e remarcado devolvem o horário. */
	status: "scheduled" | "confirmed" | "attended" | "no_show" | "cancelled" | "rescheduled";
}

export interface BloqueioExterno extends Intervalo {
	id: string;
	professionalId: string;
}

const LIBERAM_O_HORARIO = new Set(["cancelled", "rescheduled"]);

/**
 * Sobreposição meio-aberta: `[início, fim)`.
 *
 * Um atendimento que termina às 15h e outro que começa às 15h **não**
 * conflitam. Fechar o intervalo dos dois lados criaria um conflito falso em
 * toda agenda cheia, e a recepção aprenderia a ignorar o aviso.
 */
export function seSobrepoe(a: Intervalo, b: Intervalo): boolean {
	return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

export type MotivoDeRecusa =
	| "duracao_invalida"
	| "no_passado"
	| "profissional_ocupado"
	| "bloqueio_externo"
	| "fora_do_expediente";

export interface Conflito {
	motivo: MotivoDeRecusa;
	/** Em português, para a recepção. */
	explicacao: string;
	/** Com o quê bateu, quando bateu com alguma coisa. */
	comId?: string;
}

export interface Expediente {
	/** 0 = domingo. Dia ausente = não atende. */
	porDiaDaSemana: Record<number, Array<{ inicio: string; fim: string }> | undefined>;
}

export interface PedidoDeReserva {
	professionalId: string;
	startsAt: Date;
	durationMinutes: number;
	/** Ao remarcar, o próprio compromisso não conta como conflito. */
	ignorarAppointmentId?: string;
}

export interface ContextoDaAgenda {
	agora: Date;
	timeZone?: string;
	compromissos: readonly CompromissoExistente[];
	bloqueios: readonly BloqueioExterno[];
	expediente?: Expediente;
}

export function fimDe(pedido: PedidoDeReserva): Date {
	return addMinutes(pedido.startsAt, pedido.durationMinutes);
}

/**
 * Todos os conflitos, não o primeiro.
 *
 * Devolver só o primeiro faria a recepção corrigir, tentar de novo, e descobrir
 * o segundo. Três idas e voltas para marcar um horário é como um sistema perde
 * quem está de pé no balcão.
 */
export function conflitosDe(pedido: PedidoDeReserva, ctx: ContextoDaAgenda): Conflito[] {
	const conflitos: Conflito[] = [];
	const tz = ctx.timeZone ?? FUSO_PADRAO;

	if (!Number.isFinite(pedido.durationMinutes) || pedido.durationMinutes <= 0) {
		return [
			{
				motivo: "duracao_invalida",
				explicacao: "A duração do serviço precisa ser maior que zero.",
			},
		];
	}

	const janela: Intervalo = { startsAt: pedido.startsAt, endsAt: fimDe(pedido) };

	if (janela.startsAt < ctx.agora) {
		conflitos.push({
			motivo: "no_passado",
			explicacao: "Esse horário já passou.",
		});
	}

	for (const c of ctx.compromissos) {
		if (c.professionalId !== pedido.professionalId) continue;
		if (c.id === pedido.ignorarAppointmentId) continue;
		if (LIBERAM_O_HORARIO.has(c.status)) continue;
		if (!seSobrepoe(janela, c)) continue;

		conflitos.push({
			motivo: "profissional_ocupado",
			comId: c.id,
			explicacao: `Já existe atendimento das ${hora(c.startsAt, tz)} às ${hora(c.endsAt, tz)}.`,
		});
	}

	for (const b of ctx.bloqueios) {
		if (b.professionalId !== pedido.professionalId) continue;
		if (!seSobrepoe(janela, b)) continue;

		conflitos.push({
			motivo: "bloqueio_externo",
			comId: b.id,
			explicacao:
				`A agenda pessoal do profissional está ocupada das ${hora(b.startsAt, tz)} ` +
				`às ${hora(b.endsAt, tz)}.`,
		});
	}

	if (ctx.expediente && !dentroDoExpediente(janela, ctx.expediente, tz)) {
		conflitos.push({
			motivo: "fora_do_expediente",
			explicacao: "Esse horário está fora do expediente da clínica.",
		});
	}

	return conflitos;
}

export function podeReservar(pedido: PedidoDeReserva, ctx: ContextoDaAgenda): boolean {
	return conflitosDe(pedido, ctx).length === 0;
}

// ── fuso ──────────────────────────────────────────────────────────────

/** `14:30` no fuso da clínica, a partir de um instante absoluto. */
export function hora(instante: Date, tz: string = FUSO_PADRAO): string {
	return formatInTimeZone(instante, tz, "HH:mm");
}

/** `2026-08-22` no fuso da clínica. */
export function dia(instante: Date, tz: string = FUSO_PADRAO): string {
	return formatInTimeZone(instante, tz, "yyyy-MM-dd");
}

/**
 * `2026-08-22` + `14:30` no fuso da clínica → instante absoluto.
 *
 * Tudo é guardado em `timestamptz`, ou seja, em UTC. A conversão acontece **só
 * na borda**: quem digita pensa em horário local, e o banco só entende
 * instante. Misturar os dois é como um horário anda uma hora na virada do
 * horário de verão.
 */
export function instanteLocal(data: string, horaLocal: string, tz: string = FUSO_PADRAO): Date {
	return fromZonedTime(`${data}T${horaLocal}:00`, tz);
}

/** O mesmo instante, lido no fuso da clínica. Para formatar e comparar dia. */
export function noFuso(instante: Date, tz: string = FUSO_PADRAO): Date {
	return toZonedTime(instante, tz);
}

function dentroDoExpediente(j: Intervalo, e: Expediente, tz: string): boolean {
	const diaDaSemana = Number(formatInTimeZone(j.startsAt, tz, "i")) % 7;
	const faixas = e.porDiaDaSemana[diaDaSemana];
	if (!faixas?.length) return false;

	const inicio = hora(j.startsAt, tz);
	// Um atendimento que termina exatamente no fim do expediente cabe.
	const fim = hora(j.endsAt, tz);

	return faixas.some((f) => inicio >= f.inicio && fim <= f.fim);
}
