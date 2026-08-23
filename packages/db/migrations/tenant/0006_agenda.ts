import { type Kysely, sql } from "kysely";

/**
 * Agenda, bloqueios e atendimento.
 *
 * `attendances` é separada de `appointments` de propósito: **o que foi marcado
 * e o que foi feito são fatos diferentes**. Cliente de pacote costuma ter
 * vários atendimentos contra uma visita só, e é `attendances` que alimenta o
 * motor — não a agenda.
 *
 * `external_blocks` guarda o que veio do Google. Bloqueia horário e **nunca**
 * vira cliente ou atendimento: compromisso pessoal de um profissional não pode
 * virar paciente fictícia numa agenda real.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`
		create type appointment_status as enum
			('scheduled','confirmed','attended','no_show','cancelled','rescheduled')
	`.execute(db);

	await db.schema
		.createTable("appointments")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("professional_id", "uuid", (c) => c.notNull().references("professionals.id"))
		.addColumn("service_id", "uuid", (c) => c.notNull().references("services.id"))
		.addColumn("starts_at", "timestamptz", (c) => c.notNull())
		.addColumn("ends_at", "timestamptz", (c) => c.notNull())
		.addColumn("status", sql`appointment_status`, (c) => c.notNull().defaultTo("scheduled"))
		.addColumn("rescheduled_from", "uuid", (c) => c.references("appointments.id"))
		/** O evento espelhado no Google. Nulo até o primeiro push bem-sucedido. */
		.addColumn("external_event_id", "text")
		.addColumn("external_synced_at", "timestamptz")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("appointments_termina_depois", sql`ends_at > starts_at`)
		.execute();

	await db.schema
		.createIndex("appointments_inicio")
		.on("appointments")
		.column("starts_at")
		.execute();
	await db.schema
		.createIndex("appointments_cliente")
		.on("appointments")
		.columns(["client_id", "starts_at desc"])
		.execute();
	await sql`
		create index appointments_externo on appointments (external_event_id)
		where external_event_id is not null
	`.execute(db);

	/**
	 * A trava de conflito, no banco.
	 *
	 * `tstzrange` mais `exclude using gist` recusa sobreposição de horário do
	 * mesmo profissional. A regra existe também no domínio, testável sem banco;
	 * esta aqui é a que sobrevive a um caminho novo que esqueça de chamá-la, e
	 * a que resolve a corrida entre duas recepcionistas marcando ao mesmo tempo
	 * — coisa que checagem em código não resolve.
	 *
	 * Cancelado e remarcado ficam de fora: o horário volta a existir.
	 */
	await sql`create extension if not exists btree_gist schema public`.execute(db);
	await sql`
		alter table appointments add constraint appointments_sem_sobreposicao
		exclude using gist (
			professional_id with =,
			tstzrange(starts_at, ends_at, '[)') with &&
		) where (status not in ('cancelled','rescheduled'))
	`.execute(db);

	await db.schema
		.createTable("waitlist_entries")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("service_id", "uuid", (c) => c.references("services.id"))
		/** Nulo = qualquer profissional. */
		.addColumn("professional_id", "uuid", (c) => c.references("professionals.id"))
		.addColumn("earliest", "timestamptz")
		.addColumn("latest", "timestamptz")
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	/** Um calendário do Google por profissional. */
	await db.schema
		.createTable("calendar_links")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("professional_id", "uuid", (c) => c.notNull().references("professionals.id"))
		.addColumn("provider", "text", (c) => c.notNull().defaultTo("google"))
		.addColumn("external_calendar_id", "text", (c) => c.notNull())
		/** Refresh token OAuth, cifrado em repouso. Nunca logado. */
		.addColumn("credentials", "jsonb", (c) => c.notNull())
		.addColumn("sync_token", "text")
		.addColumn("channel_id", "text")
		.addColumn("channel_expires_at", "timestamptz")
		.addColumn("status", "text", (c) => c.notNull().defaultTo("connected"))
		.addColumn("last_synced_at", "timestamptz")
		.addColumn("last_error", "text")
		.addUniqueConstraint("calendar_links_um_por_profissional", ["professional_id", "provider"])
		.addCheckConstraint(
			"calendar_links_status_known",
			sql`status in ('connected','expired','revoked','error')`,
		)
		.execute();

	await db.schema
		.createTable("external_blocks")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("calendar_link_id", "uuid", (c) =>
			c.notNull().references("calendar_links.id").onDelete("cascade"),
		)
		.addColumn("professional_id", "uuid", (c) => c.notNull().references("professionals.id"))
		.addColumn("external_event_id", "text", (c) => c.notNull())
		.addColumn("starts_at", "timestamptz", (c) => c.notNull())
		.addColumn("ends_at", "timestamptz", (c) => c.notNull())
		/**
		 * Guardado só para o próprio profissional ver. Nunca mostrado a
		 * cliente, nunca mandado ao modelo — "consulta médica" no calendário
		 * pessoal de alguém não é assunto da clínica.
		 */
		.addColumn("title", "text")
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addUniqueConstraint("external_blocks_idempotente", ["calendar_link_id", "external_event_id"])
		.execute();

	await db.schema
		.createIndex("external_blocks_profissional")
		.on("external_blocks")
		.columns(["professional_id", "starts_at"])
		.execute();

	await db.schema
		.createTable("attendances")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/**
		 * Nulo é legítimo: atendimento sem agendamento acontece (encaixe), e
		 * cliente de pacote tem vários atendimentos contra uma visita só.
		 */
		.addColumn("appointment_id", "uuid", (c) => c.unique().references("appointments.id"))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("professional_id", "uuid", (c) => c.notNull().references("professionals.id"))
		.addColumn("service_id", "uuid", (c) => c.notNull().references("services.id"))
		.addColumn("performed_at", "timestamptz", (c) => c.notNull())
		.addColumn("notes", "text")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("attendances_cliente")
		.on("attendances")
		.columns(["client_id", "performed_at desc"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	for (const t of [
		"attendances",
		"external_blocks",
		"calendar_links",
		"waitlist_entries",
		"appointments",
	]) {
		await db.schema.dropTable(t).ifExists().execute();
	}
	await sql`drop type if exists appointment_status`.execute(db);
}
