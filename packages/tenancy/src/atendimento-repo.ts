import type {
	AgendamentoParaConcluir,
	AtendimentoParaGravar,
	SituacaoDoAgendamento,
} from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O dia da profissional, e o que ela marca como feito.
 *
 * `attendances` é o que aconteceu; `appointments` é o que estava combinado.
 * O motor lê a primeira, e é por isso que o botão escreve lá.
 */

export interface LinhaDoDia {
	id: string;
	clientId: string;
	cliente: string;
	serviceId: string;
	servico: string;
	categoria: string | null;
	professionalId: string;
	startsAt: Date;
	endsAt: Date;
	status: SituacaoDoAgendamento;
	jaConcluido: boolean;
	/** Já existe registro clínico escrito para este atendimento. */
	temProntuario: boolean;
	fotos: number;
}

/**
 * O dia de uma profissional.
 *
 * Filtra por profissional no SQL e não na tela: o app é dela, e trazer a
 * agenda da clínica inteira para depois esconder é como um bug vira
 * vazamento entre colegas.
 */
export async function lerDiaDaProfissional(
	tx: TenantTx,
	professionalId: string,
	inicio: Date,
	fim: Date,
): Promise<LinhaDoDia[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		cliente: string;
		service_id: string;
		servico: string;
		categoria: string | null;
		professional_id: string;
		starts_at: Date;
		ends_at: Date;
		status: SituacaoDoAgendamento;
		ja_concluido: boolean;
		tem_prontuario: boolean;
		fotos: string;
	}>`
		select
			a.id, a.client_id, c.name as cliente, a.service_id,
			coalesce(s.display_name, s.name) as servico, s.category as categoria,
			a.professional_id, a.starts_at, a.ends_at, a.status,
			(at.id is not null) as ja_concluido,
			exists (
				select 1 from clinical_records r where r.attendance_id = at.id
			) as tem_prontuario,
			(
				select count(*) from clinical_attachments ca
				join clinical_records r2 on r2.id = ca.record_id
				where r2.attendance_id = at.id
			) as fotos
		from appointments a
		join clients c on c.id = a.client_id
		join services s on s.id = a.service_id
		left join attendances at on at.appointment_id = a.id
		where a.professional_id = ${professionalId}
		  and a.starts_at >= ${inicio} and a.starts_at < ${fim}
		  and a.status not in ('cancelled','rescheduled')
		order by a.starts_at
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		cliente: r.cliente,
		serviceId: r.service_id,
		servico: r.servico,
		categoria: r.categoria,
		professionalId: r.professional_id,
		startsAt: new Date(r.starts_at),
		endsAt: new Date(r.ends_at),
		status: r.status,
		jaConcluido: r.ja_concluido,
		temProntuario: r.tem_prontuario,
		fotos: Number(r.fotos),
	}));
}

/** Um agendamento na forma que a decisão de concluir precisa. */
export async function lerParaConcluir(
	tx: TenantTx,
	appointmentId: string,
	professionalId: string,
): Promise<AgendamentoParaConcluir | null> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		professional_id: string;
		service_id: string;
		starts_at: Date;
		status: SituacaoDoAgendamento;
		ja_concluido: boolean;
	}>`
		select a.id, a.client_id, a.professional_id, a.service_id, a.starts_at, a.status,
		       (at.id is not null) as ja_concluido
		from appointments a
		left join attendances at on at.appointment_id = a.id
		where a.id = ${appointmentId} and a.professional_id = ${professionalId}
	`.execute(tx);

	const r = rows[0];
	if (!r) return null;
	return {
		id: r.id,
		clientId: r.client_id,
		professionalId: r.professional_id,
		serviceId: r.service_id,
		startsAt: new Date(r.starts_at),
		status: r.status,
		jaConcluido: r.ja_concluido,
	};
}

/**
 * Grava o atendimento e marca o agendamento.
 *
 * `on conflict (appointment_id) do nothing` fecha a corrida que a checagem em
 * código não fecha: dois toques no botão em duas requisições ao mesmo tempo
 * passam os dois pela leitura antes de qualquer um escrever. A unicidade no
 * banco é o que impede duas sessões descontadas do pacote da cliente.
 */
export async function gravarAtendimento(
	tx: TenantTx,
	a: AtendimentoParaGravar,
): Promise<{ id: string; jaExistia: boolean }> {
	const { rows } = await sql<{ id: string }>`
		insert into attendances (appointment_id, client_id, professional_id, service_id, performed_at)
		values (${a.appointmentId}, ${a.clientId}, ${a.professionalId}, ${a.serviceId}, ${a.performedAt})
		on conflict (appointment_id) do nothing
		returning id
	`.execute(tx);

	if (rows[0]) {
		await sql`update appointments set status = 'attended' where id = ${a.appointmentId}`.execute(
			tx,
		);
		return { id: rows[0].id, jaExistia: false };
	}

	const existente = await sql<{ id: string }>`
		select id from attendances where appointment_id = ${a.appointmentId}
	`.execute(tx);
	return { id: existente.rows[0]?.id as string, jaExistia: true };
}

/** O atendimento já gravado para este agendamento, se houver. */
export async function lerAtendimentoDoAgendamento(
	tx: TenantTx,
	appointmentId: string,
): Promise<string | null> {
	const { rows } = await sql<{ id: string }>`
		select id from attendances where appointment_id = ${appointmentId}
	`.execute(tx);
	return rows[0]?.id ?? null;
}

export async function marcarComoFalta(tx: TenantTx, appointmentId: string): Promise<void> {
	await sql`update appointments set status = 'no_show' where id = ${appointmentId}`.execute(tx);
}

/** Quem é a profissional deste usuário, se for uma. */
export async function profissionalDoUsuario(tx: TenantTx, userId: string): Promise<string | null> {
	const { rows } = await sql<{ id: string }>`
		select id from professionals where user_id = ${userId} and active
	`.execute(tx);
	return rows[0]?.id ?? null;
}
