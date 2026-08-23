import { type Kysely, sql } from "kysely";

/**
 * A vaga que abre e quem foi avisada dela.
 *
 * `waitlist_entries` já existia: é quem quer ser encaixada. Faltavam os dois
 * fatos que fazem a lista funcionar — **qual vaga abriu** e **quem já foi
 * avisada de qual vaga**.
 *
 * Não há contador de avisos na entrada da fila. Contador denormalizado erra:
 * um aviso que falhou no envio incrementaria mesmo assim, e a ordem da fila
 * passaria a punir quem nunca recebeu nada. Os números saem de
 * `waitlist_notices`, que é o registro do que de fato aconteceu.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("waitlist_offers")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/** O cancelamento que abriu a vaga. Nulo se o buraco veio de outro caminho. */
		.addColumn("appointment_id", "uuid", (c) => c.references("appointments.id"))
		.addColumn("professional_id", "uuid", (c) => c.notNull().references("professionals.id"))
		.addColumn("service_id", "uuid", (c) => c.notNull().references("services.id"))
		.addColumn("starts_at", "timestamptz", (c) => c.notNull())
		.addColumn("ends_at", "timestamptz", (c) => c.notNull())
		/**
		 * Quem confirmou primeiro. **É esta coluna que resolve a corrida**: o
		 * `update ... where confirmed_entry_id is null` só acerta uma linha, e
		 * as duas mensagens de WhatsApp que chegaram no mesmo segundo recebem
		 * respostas diferentes porque o banco decidiu, não a aplicação.
		 */
		.addColumn("confirmed_entry_id", "uuid", (c) => c.references("waitlist_entries.id"))
		.addColumn("confirmed_at", "timestamptz")
		/** O agendamento criado pela confirmação. */
		.addColumn("booked_appointment_id", "uuid", (c) => c.references("appointments.id"))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("waitlist_offers_termina_depois", sql`ends_at > starts_at`)
		.execute();

	await db.schema
		.createTable("waitlist_notices")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("offer_id", "uuid", (c) =>
			c.notNull().references("waitlist_offers.id").onDelete("cascade"),
		)
		.addColumn("entry_id", "uuid", (c) => c.notNull().references("waitlist_entries.id"))
		.addColumn("sent_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/** Nulo enquanto não responder. A diferença para `sent_at` é a rapidez. */
		.addColumn("responded_at", "timestamptz")
		/**
		 * Duas vagas abrindo no mesmo minuto não podem gerar dois avisos da
		 * mesma vaga para a mesma pessoa.
		 */
		.addUniqueConstraint("waitlist_notices_um_por_vaga", ["offer_id", "entry_id"])
		.execute();

	await db.schema
		.createIndex("waitlist_notices_entrada")
		.on("waitlist_notices")
		.column("entry_id")
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("waitlist_notices").ifExists().execute();
	await db.schema.dropTable("waitlist_offers").ifExists().execute();
}
