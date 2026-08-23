import type { EntradaDaEspera, PortasDaConfirmacao, PortasDaVaga, VagaAberta } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A lista de espera contra o banco.
 *
 * Duas coisas moram aqui e em nenhum outro lugar: os números que ordenam a
 * fila (derivados de `waitlist_notices`, nunca de contador guardado) e a
 * **corrida da confirmação**, que é uma linha de `update ... where
 * confirmed_entry_id is null`. Checagem em código não resolve duas mensagens
 * chegando no mesmo segundo; uma linha de SQL resolve.
 */

export interface VagaLiberada extends VagaAberta {
	appointmentId: string;
}

/**
 * Cancela e devolve o buraco que ficou.
 *
 * Devolve `null` quando não havia nada para cancelar ou já estava cancelado —
 * dois cliques no botão não podem abrir duas vagas para o mesmo horário.
 */
export async function cancelarAtendimento(
	tx: TenantTx,
	appointmentId: string,
): Promise<VagaLiberada | null> {
	const { rows } = await sql<{
		id: string;
		professional_id: string;
		service_id: string;
		starts_at: Date;
		ends_at: Date;
	}>`
		update appointments set status = 'cancelled'
		where id = ${appointmentId} and status not in ('cancelled','rescheduled')
		returning id, professional_id, service_id, starts_at, ends_at
	`.execute(tx);

	const r = rows[0];
	if (!r) return null;
	return {
		appointmentId: r.id,
		professionalId: r.professional_id,
		serviceId: r.service_id,
		startsAt: new Date(r.starts_at),
		endsAt: new Date(r.ends_at),
	};
}

export function portasDaVaga(tx: TenantTx): PortasDaVaga {
	return {
		/**
		 * A fila inteira e ativa, sem filtrar por serviço ou profissional.
		 *
		 * O filtro é do domínio (`cabemNaVaga`) porque preferência nula é
		 * curinga, e essa regra escrita duas vezes — uma em SQL, outra em
		 * TypeScript — é a regra que vai divergir.
		 */
		async lerFila(): Promise<EntradaDaEspera[]> {
			const { rows } = await sql<{
				id: string;
				client_id: string;
				nome: string;
				service_id: string | null;
				professional_id: string | null;
				earliest: Date | null;
				latest: Date | null;
				avisos: string;
				respostas: string;
				minutos: string | null;
				created_at: Date;
			}>`
				select e.id, e.client_id, c.name as nome, e.service_id, e.professional_id,
				       e.earliest, e.latest, e.created_at,
				       count(n.id) as avisos,
				       count(n.responded_at) as respostas,
				       avg(extract(epoch from (n.responded_at - n.sent_at)) / 60) as minutos
				from waitlist_entries e
				join clients c on c.id = e.client_id
				left join waitlist_notices n on n.entry_id = e.id
				where e.active and c.opted_out_at is null
				group by e.id, c.name
			`.execute(tx);

			return rows.map((r) => ({
				id: r.id,
				clientId: r.client_id,
				nome: r.nome,
				serviceId: r.service_id,
				professionalId: r.professional_id,
				earliest: r.earliest ? new Date(r.earliest) : null,
				latest: r.latest ? new Date(r.latest) : null,
				avisos: Number(r.avisos),
				respostas: Number(r.respostas),
				minutosMedioAteResponder: r.minutos === null ? null : Number(r.minutos),
				criadaEm: new Date(r.created_at),
			}));
		},

		async abrirVaga(vaga, appointmentId) {
			const { rows } = await sql<{ id: string }>`
				insert into waitlist_offers
					(appointment_id, professional_id, service_id, starts_at, ends_at)
				values (${appointmentId}, ${vaga.professionalId}, ${vaga.serviceId},
				        ${vaga.startsAt}, ${vaga.endsAt})
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		},

		/**
		 * `on conflict do nothing` mais `returning`: quem sai da lista é quem
		 * de fato virou aviso novo. Quem já tinha não recebe segunda mensagem.
		 */
		async registrarAvisos(offerId, entradaIds) {
			if (entradaIds.length === 0) return [];
			const { rows } = await sql<{ entry_id: string }>`
				insert into waitlist_notices (offer_id, entry_id)
				select ${offerId}, unnest(${[...entradaIds]}::uuid[])
				on conflict (offer_id, entry_id) do nothing
				returning entry_id
			`.execute(tx);
			return rows.map((r) => r.entry_id);
		},
	};
}

export function portasDaConfirmacao(tx: TenantTx): PortasDaConfirmacao {
	return {
		async registrarResposta(offerId, entradaId, quando) {
			await sql`
				update waitlist_notices set responded_at = ${quando}
				where offer_id = ${offerId} and entry_id = ${entradaId} and responded_at is null
			`.execute(tx);
		},

		/**
		 * A corrida.
		 *
		 * O `update` condicional acerta uma linha e só uma. Quem acertou marca
		 * o agendamento; quem não acertou lê quem ganhou. Se a trava de
		 * sobreposição recusar o agendamento — porque a recepção marcou aquele
		 * horário na mão nesse meio-tempo — a transação inteira volta atrás e a
		 * vaga continua aberta, que é o estado verdadeiro.
		 */
		async tentarTomar(offerId, entradaId) {
			const tomada = await sql<{
				client_id: string;
				professional_id: string;
				service_id: string;
				starts_at: Date;
				ends_at: Date;
			}>`
				update waitlist_offers o set confirmed_entry_id = ${entradaId}, confirmed_at = now()
				from waitlist_entries e
				where o.id = ${offerId} and o.confirmed_entry_id is null and e.id = ${entradaId}
				returning e.client_id, o.professional_id, o.service_id, o.starts_at, o.ends_at
			`.execute(tx);

			const v = tomada.rows[0];
			if (v) {
				const ag = await sql<{ id: string }>`
					insert into appointments
						(client_id, professional_id, service_id, starts_at, ends_at, status)
					values (${v.client_id}, ${v.professional_id}, ${v.service_id},
					        ${v.starts_at}, ${v.ends_at}, 'confirmed')
					returning id
				`.execute(tx);
				await sql`
					update waitlist_offers set booked_appointment_id = ${ag.rows[0]?.id}
					where id = ${offerId}
				`.execute(tx);
				/** Quem levou a vaga sai da fila: já foi encaixada. */
				await sql`update waitlist_entries set active = false where id = ${entradaId}`.execute(tx);
				return { confirmadaPor: entradaId };
			}

			const { rows } = await sql<{ confirmed_entry_id: string | null }>`
				select confirmed_entry_id from waitlist_offers where id = ${offerId}
			`.execute(tx);
			return { confirmadaPor: rows[0]?.confirmed_entry_id ?? null };
		},
	};
}
