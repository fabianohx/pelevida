import { type Kysely, sql } from "kysely";

/**
 * O motor: oportunidades, mensagens e desfechos.
 *
 * A unicidade `(client_id, kind, detected_on)` é o que impede a varredura de
 * amanhã de criar de novo a oportunidade de hoje. Sem ela, uma cliente sumida
 * geraria um card por noite até alguém responder — e o Radar viraria a caixa de
 * entrada que ele existe para não ser.
 *
 * `guardrail_verdict` guarda **todas** as regras, passem ou não. Um log só das
 * que falharam responde "por que bloqueou"; a clínica também pergunta "por que
 * não bloqueou", e essa só o registro completo responde.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`
		create type opportunity_kind as enum (
			'return_due','lapsed','first_visit_risk','idle_credit',
			'plan_expiring','birthday','post_procedure','schedule_gap'
		)
	`.execute(db);

	await sql`create type opportunity_route as enum ('autopilot','radar','held','dropped')`.execute(
		db,
	);

	await db.schema
		.createTable("opportunities")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/** Nulo em oportunidade da clínica, como buraco na agenda. */
		.addColumn("client_id", "uuid", (c) => c.references("clients.id"))
		.addColumn("kind", sql`opportunity_kind`, (c) => c.notNull())
		.addColumn("detected_on", "date", (c) => c.notNull())
		.addColumn("expected_value_cents", "bigint", (c) => c.notNull())
		.addColumn("return_probability", sql`numeric(4,3)`, (c) => c.notNull())
		.addColumn("score_cents", "bigint", (c) => c.notNull())
		/** A conta que o card mostra e que a pessoa confere. */
		.addColumn("evidence", "jsonb", (c) => c.notNull())
		.addColumn("route", sql`opportunity_route`, (c) => c.notNull())
		.addColumn("route_reason", "text", (c) => c.notNull())
		.addColumn("status", "text", (c) => c.notNull().defaultTo("open"))
		.addColumn("resolved_at", "timestamptz")
		.addColumn("resolved_by", "uuid")
		/** Quando o card deixa de fazer sentido. */
		.addColumn("expires_on", "date")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"opportunities_status_known",
			sql`status in ('open','approved','edited','rejected','sent','expired')`,
		)
		.addCheckConstraint(
			"opportunities_probabilidade",
			sql`return_probability > 0 and return_probability <= 1`,
		)
		.execute();

	/**
	 * Uma oportunidade por cliente, tipo e dia.
	 *
	 * Índice único parcial em vez de constraint porque `client_id` é nulo em
	 * oportunidade da clínica, e `unique` com nulo deixa duplicar.
	 */
	await sql`
		create unique index opportunities_uma_por_dia
		on opportunities (client_id, kind, detected_on)
		where client_id is not null
	`.execute(db);

	await sql`
		create index opportunities_fila on opportunities (route, status, score_cents desc)
	`.execute(db);

	/** A autonomia por tipo de mensagem, e o que sustenta a promoção. */
	await db.schema
		.createTable("message_types")
		.addColumn("kind", sql`opportunity_kind`, (c) => c.primaryKey())
		.addColumn("autonomy", "text", (c) => c.notNull().defaultTo("manual"))
		/**
		 * `true` = nunca promovível. Dinheiro, resultado clínico e reclamação
		 * nascem assim e o produto não tem tela para mudar.
		 */
		.addColumn("autonomy_locked", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("approvals_clean", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("rejections_streak", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"message_types_autonomy_known",
			sql`autonomy in ('manual','approve','auto')`,
		)
		/** A trava é do banco, não da tela: tipo travado nunca fica automático. */
		.addCheckConstraint(
			"message_types_travado_nao_automatiza",
			sql`not autonomy_locked or autonomy = 'manual'`,
		)
		.execute();

	await db.schema
		.createTable("messages")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("opportunity_id", "uuid", (c) => c.references("opportunities.id"))
		.addColumn("channel", "text", (c) => c.notNull())
		.addColumn("body", "text", (c) => c.notNull())
		/** O rascunho antes da edição humana. Serve para medir o motor. */
		.addColumn("body_original", "text")
		/** Todas as regras e o resultado de cada uma. */
		.addColumn("guardrail_verdict", "jsonb", (c) => c.notNull())
		.addColumn("queued_at", "timestamptz")
		.addColumn("sent_at", "timestamptz")
		.addColumn("delivered_at", "timestamptz")
		.addColumn("read_at", "timestamptz")
		.addColumn("replied_at", "timestamptz")
		.addColumn("failed_at", "timestamptz")
		.addColumn("failure_reason", "text")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("messages_cliente")
		.on("messages")
		.columns(["client_id", "sent_at desc"])
		.execute();

	/**
	 * Nada com veredicto de bloqueio entra na fila de envio.
	 *
	 * A regra existe no domínio e de novo aqui, porque a fila de envio é o
	 * último lugar do sistema em que um erro ainda é reversível.
	 */
	await sql`
		alter table messages add constraint messages_bloqueada_nao_enfileira
		check (
			queued_at is null
			or coalesce(guardrail_verdict ->> 'veredicto', '') <> 'block'
		)
	`.execute(db);

	await db.schema
		.createTable("outcomes")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("opportunity_id", "uuid", (c) => c.notNull().unique().references("opportunities.id"))
		.addColumn("replied", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("booked", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("attended", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("purchased_cents", "bigint", (c) => c.notNull().defaultTo(0))
		/** Qual agendamento e qual venda fecharam o ciclo. */
		.addColumn("appointment_id", "uuid", (c) => c.references("appointments.id"))
		.addColumn("sale_id", "uuid", (c) => c.references("sales.id"))
		.addColumn("observed_until", "date", (c) => c.notNull())
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	/**
	 * A auditoria da plataforma: o que o teto reteve, o que o revisor suprimiu.
	 *
	 * Fica no schema da clínica e não num log global porque a pergunta é sempre
	 * dela: "por que a Maria não apareceu no Radar ontem?".
	 */
	await db.schema
		.createTable("platform_audit")
		.addColumn("id", "bigserial", (c) => c.primaryKey())
		.addColumn("at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("event", "text", (c) => c.notNull())
		.addColumn("opportunity_id", "uuid", (c) => c.references("opportunities.id"))
		.addColumn("detail", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
		.execute();

	await db.schema
		.createIndex("platform_audit_evento")
		.on("platform_audit")
		.columns(["event", "at desc"])
		.execute();

	/**
	 * O que o motor aprendeu, por tipo. Alimenta a probabilidade da próxima
	 * varredura, e é lida **dentro** de `withTenant` — uma clínica nunca treina
	 * a outra.
	 */
	await sql`
		create view local_stats as
		select
			o.kind,
			count(*) filter (where o.status in ('sent','approved','edited'))::int as enviadas,
			count(*) filter (where r.booked or r.purchased_cents > 0)::int as converteram
		from opportunities o
		left join outcomes r on r.opportunity_id = o.id
		group by o.kind
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists local_stats`.execute(db);
	for (const t of ["platform_audit", "outcomes", "messages", "message_types", "opportunities"]) {
		await db.schema.dropTable(t).ifExists().execute();
	}
	await sql`drop type if exists opportunity_route`.execute(db);
	await sql`drop type if exists opportunity_kind`.execute(db);
}
