import { type Kysely, sql } from "kysely";

/**
 * Planos e mensalidades.
 *
 * O crédito concedido por ciclo é **maior** que a mensalidade, de propósito:
 * essa margem é a oferta. R$ 300 por mês que viram R$ 400 de crédito é o que
 * faz a cliente assinar, e um `check` exigindo `credit >= monthly` seria o
 * banco recusando o produto.
 *
 * `monthly_cents` é copiado para `memberships` na assinatura e **congelado**.
 * Reajustar o plano amanhã não pode reescrever o que uma cliente contratou.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("plans")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("monthly_cents", "bigint", (c) => c.notNull())
		/** Deliberadamente acima da mensalidade. É a oferta, não um erro. */
		.addColumn("credit_cents", "bigint", (c) => c.notNull())
		.addColumn("validity_months", "integer", (c) => c.notNull())
		.addColumn("credit_rolls_over", "boolean", (c) => c.notNull().defaultTo(true))
		/** Nulo com `credit_rolls_over` = teto infinito; a clínica escolhe. */
		.addColumn("rollover_cap_months", "integer")
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("plans_valores", sql`monthly_cents > 0 and credit_cents > 0`)
		.addCheckConstraint("plans_validade", sql`validity_months >= 1`)
		.execute();

	await db.schema
		.createTable("memberships")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("plan_id", "uuid", (c) => c.notNull().references("plans.id"))
		/** Congelado na assinatura. Reajuste não reescreve história. */
		.addColumn("monthly_cents", "bigint", (c) => c.notNull())
		.addColumn("credit_cents", "bigint", (c) => c.notNull())
		.addColumn("status", "text", (c) => c.notNull().defaultTo("active"))
		/** O id da assinatura no Asaas. Único: dois vínculos seriam duas cobranças. */
		.addColumn("gateway_subscription_id", "text", (c) => c.unique())
		.addColumn("started_at", "date", (c) => c.notNull())
		.addColumn("expires_on", "date", (c) => c.notNull())
		.addColumn("cancelled_at", "date")
		/** Estado de cobrança. Aparece na tela e **nunca** entra em piloto automático. */
		.addColumn("failed_attempts", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("last_failure_reason", "text")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"memberships_status_known",
			sql`status in ('active','past_due','cancelled')`,
		)
		.addCheckConstraint("memberships_periodo", sql`expires_on >= started_at`)
		.execute();

	await db.schema
		.createIndex("memberships_cobranca")
		.on("memberships")
		.columns(["status", "expires_on"])
		.execute();
	await db.schema
		.createIndex("memberships_cliente")
		.on("memberships")
		.column("client_id")
		.execute();

	/**
	 * O razão do crédito.
	 *
	 * O saldo **não é coluna**. É a soma deste razão, e a razão é a mesma dos
	 * pacotes: contador de dinheiro que alguém mantém à mão diverge, e aqui a
	 * divergência é a cliente pagando de novo por crédito que já tinha.
	 *
	 * Concessão entra positiva, gasto entra negativo. A soma nunca pode ficar
	 * negativa — garantido em `gastarCredito`, que trava a linha antes de
	 * conferir, e conferido por teste com duas transações concorrentes.
	 */
	await db.schema
		.createTable("membership_events")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("membership_id", "uuid", (c) => c.notNull().references("memberships.id"))
		.addColumn("kind", "text", (c) => c.notNull())
		/** Positivo concede, negativo gasta. Zero é falha de cobrança. */
		.addColumn("amount_cents", "bigint", (c) => c.notNull())
		.addColumn("occurred_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/** A venda que consumiu o crédito, quando foi gasto no caixa. */
		.addColumn("sale_id", "uuid", (c) => c.references("sales.id"))
		/**
		 * O id do evento no gateway. Único quando presente: o Asaas reentrega
		 * webhook, e reentrega sem isto é crédito concedido duas vezes.
		 */
		.addColumn("gateway_event_id", "text", (c) => c.unique())
		.addColumn("gateway_payload", "jsonb")
		.addCheckConstraint(
			"membership_events_kind_known",
			sql`kind in ('charged','failed','credit_added','credit_spent','credit_expired')`,
		)
		.addCheckConstraint(
			"membership_events_sinal",
			sql`(kind in ('credit_added','charged') and amount_cents >= 0)
			 or (kind in ('credit_spent','credit_expired') and amount_cents <= 0)
			 or (kind = 'failed' and amount_cents = 0)`,
		)
		.execute();

	await db.schema
		.createIndex("membership_events_mensalidade")
		.on("membership_events")
		.columns(["membership_id", "occurred_at"])
		.execute();

	/** O saldo, calculado. Toda tela e toda regra lê daqui. */
	await sql`
		create view membership_balances as
		select
			m.id, m.client_id, m.plan_id, m.monthly_cents, m.credit_cents,
			m.status, m.started_at, m.expires_on, m.failed_attempts, m.last_failure_reason,
			coalesce(sum(e.amount_cents) filter (
				where e.kind in ('credit_added','credit_spent','credit_expired')
			), 0)::bigint as credit_balance_cents
		from memberships m
		left join membership_events e on e.membership_id = m.id
		group by m.id
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists membership_balances`.execute(db);
	await db.schema.dropTable("membership_events").ifExists().execute();
	await db.schema.dropTable("memberships").ifExists().execute();
	await db.schema.dropTable("plans").ifExists().execute();
}
