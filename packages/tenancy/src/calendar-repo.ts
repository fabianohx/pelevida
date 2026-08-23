import type { PortasDoPull, StatusDoVinculo } from "@pelevia/core";
import type { BlocoExterno } from "@pelevia/ports";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Persistência dos bloqueios vindos do calendário externo.
 *
 * **Nenhuma função deste arquivo escreve em `clients`, `appointments` ou
 * `attendances`.** A regra 7 diz que evento do Google nunca vira cliente nem
 * atendimento, e o jeito de garantir isso é não haver código que o faça — não
 * haver lembrete de que não se deve.
 */

export interface OpcoesDoPull {
	professionalId: string;
}

export function portasDoPull(
	tx: TenantTx,
	calendario: PortasDoPull["calendario"],
	opts: OpcoesDoPull,
): PortasDoPull {
	return {
		calendario,

		async salvarBlocos(linkId: string, blocos: readonly BlocoExterno[]) {
			for (const b of blocos) {
				/**
				 * `on conflict` na chave `(calendar_link_id, external_event_id)`:
				 * o mesmo evento chega de novo a cada sincronização incremental, e
				 * sem isto a agenda encheria de duplicata a cada passada.
				 */
				await sql`
					insert into external_blocks
						(calendar_link_id, professional_id, external_event_id, starts_at, ends_at, title)
					values (${linkId}, ${opts.professionalId}, ${b.externalEventId},
					        ${b.startsAt}, ${b.endsAt}, ${b.titulo})
					on conflict (calendar_link_id, external_event_id) do update set
						starts_at = excluded.starts_at,
						ends_at = excluded.ends_at,
						title = excluded.title,
						updated_at = now()
				`.execute(tx);
			}
		},

		async removerBlocos(linkId: string, ids: readonly string[]) {
			if (ids.length === 0) return;
			await sql`
				delete from external_blocks
				where calendar_link_id = ${linkId} and external_event_id = any(${[...ids]})
			`.execute(tx);
		},

		async registrarSync(linkId: string, syncToken: string, quando: Date) {
			await sql`
				update calendar_links
				set sync_token = ${syncToken}, last_synced_at = ${quando}
				where id = ${linkId}
			`.execute(tx);
		},

		async registrarEstado(linkId: string, status: StatusDoVinculo, mensagem: string | null) {
			await sql`
				update calendar_links set status = ${status}, last_error = ${mensagem}
				where id = ${linkId}
			`.execute(tx);
		},
	};
}

export interface VinculoDeCalendario {
	id: string;
	professionalId: string;
	profissional: string;
	externalCalendarId: string;
	credentials: unknown;
	syncToken: string | null;
	channelId: string | null;
	channelExpiresAt: Date | null;
	status: StatusDoVinculo;
	lastSyncedAt: Date | null;
	lastError: string | null;
}

export async function lerVinculos(tx: TenantTx): Promise<VinculoDeCalendario[]> {
	const { rows } = await sql<{
		id: string;
		professional_id: string;
		profissional: string;
		external_calendar_id: string;
		credentials: unknown;
		sync_token: string | null;
		channel_id: string | null;
		channel_expires_at: Date | null;
		status: StatusDoVinculo;
		last_synced_at: Date | null;
		last_error: string | null;
	}>`
		select l.id, l.professional_id, p.name as profissional, l.external_calendar_id,
		       l.credentials, l.sync_token, l.channel_id, l.channel_expires_at,
		       l.status, l.last_synced_at, l.last_error
		from calendar_links l
		join professionals p on p.id = l.professional_id
		order by p.name
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		professionalId: r.professional_id,
		profissional: r.profissional,
		externalCalendarId: r.external_calendar_id,
		credentials: r.credentials,
		syncToken: r.sync_token,
		channelId: r.channel_id,
		channelExpiresAt: r.channel_expires_at,
		status: r.status,
		lastSyncedAt: r.last_synced_at,
		lastError: r.last_error,
	}));
}

export async function registrarCanal(
	tx: TenantTx,
	linkId: string,
	channelId: string,
	expiresAt: Date,
): Promise<void> {
	await sql`
		update calendar_links set channel_id = ${channelId}, channel_expires_at = ${expiresAt}
		where id = ${linkId}
	`.execute(tx);
}
