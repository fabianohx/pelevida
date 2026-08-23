import type { ClinicaNaFila } from "@pelevia/core";
import { sql } from "kysely";
import { controlDb } from "./control";

/**
 * A fila da noite, lida do catálogo.
 *
 * Só clínica `active`: suspensa não recebe mensagem, e migrando está com o
 * schema em movimento — varrer no meio de uma migração é ler metade de cada
 * lado.
 *
 * `last_swept_at` fica no **catálogo** e não no schema da clínica, de propósito:
 * é o agendador que precisa dele, e o agendador não abre uma conexão por
 * clínica só para descobrir se ela já rodou. Uma consulta ao controle responde
 * pela frota inteira.
 */

export async function clinicasParaVarrer(): Promise<ClinicaNaFila[]> {
	const { rows } = await sql<{
		id: string;
		timezone: string;
		datasource_id: string;
		last_swept_at: Date | null;
	}>`
		select id, timezone, datasource_id, last_swept_at
		from tenants
		where status = 'active' and write_frozen_at is null
		order by id
	`.execute(controlDb());

	return rows.map((r) => ({
		tenantId: r.id,
		fuso: r.timezone,
		datasourceId: r.datasource_id,
		ultimaVarredura: r.last_swept_at ? new Date(r.last_swept_at) : null,
	}));
}

/**
 * Carimba que a clínica rodou.
 *
 * Escrito **depois** da varredura, nunca antes: uma marcação otimista faria
 * uma noite que estourou parecer feita, e o Radar amanheceria vazio sem
 * ninguém saber por quê. Marcar depois pode repetir uma varredura numa queda
 * entre a varredura e o carimbo — e repetir é barato, porque o `unique` de
 * `(client_id, kind, detected_on)` não deixa nascer card em dobro.
 */
export async function marcarVarredura(tenantId: string, quando: Date): Promise<void> {
	await sql`
		update tenants set last_swept_at = ${quando} where id = ${tenantId}
	`.execute(controlDb());
}
