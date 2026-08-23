import { type Kysely, sql } from "kysely";

/**
 * Pacote promocional: serviços e produtos num preço abaixo da soma das partes.
 *
 * `list_cents` é o preço de tabela **congelado no momento em que o combo foi
 * montado**. Sem congelar, reajustar um serviço amanhã mudaria a economia
 * anunciada de um combo que já está na vitrine — e a cliente veria um desconto
 * diferente do que ouviu ontem.
 *
 * A regra "abaixo da soma das partes" mora no domínio, não aqui: ela depende
 * da soma dos itens, e um `check` de tabela não enxerga outra tabela. Aqui fica
 * o que dá para garantir: preço positivo e item com um alvo só.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("bundles")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("price_cents", "bigint", (c) => c.notNull())
		/** Nulo = as sessões que ele concede não vencem. */
		.addColumn("validity_days", "integer")
		.addColumn("status", "text", (c) => c.notNull().defaultTo("draft"))
		.addColumn("highlight", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("bundles_status_known", sql`status in ('draft','active','retired')`)
		.addCheckConstraint("bundles_preco", sql`price_cents > 0`)
		.execute();

	await db.schema
		.createTable("bundle_items")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("bundle_id", "uuid", (c) => c.notNull().references("bundles.id").onDelete("cascade"))
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("service_id", "uuid", (c) => c.references("services.id"))
		.addColumn("product_id", "uuid", (c) => c.references("products.id"))
		.addColumn("quantity", "integer", (c) => c.notNull().defaultTo(1))
		/** Preço de tabela congelado na montagem. É a base da economia anunciada. */
		.addColumn("list_cents", "bigint", (c) => c.notNull())
		.addCheckConstraint("bundle_items_kind_known", sql`kind in ('service','product')`)
		.addCheckConstraint("bundle_items_quantidade", sql`quantity >= 1`)
		.addCheckConstraint("bundle_items_valor", sql`list_cents >= 0`)
		/** Um alvo, e exatamente um: item sem alvo não vira nada na venda. */
		.addCheckConstraint("bundle_items_um_alvo", sql`num_nonnulls(service_id, product_id) = 1`)
		.addCheckConstraint(
			"bundle_items_alvo_bate_com_tipo",
			sql`(kind = 'service' and service_id is not null)
			 or (kind = 'product' and product_id is not null)`,
		)
		.execute();

	await db.schema
		.createIndex("bundle_items_combo")
		.on("bundle_items")
		.column("bundle_id")
		.execute();

	/** De qual combo veio a venda, quando veio de um. */
	await sql`alter table sales add column bundle_id uuid references bundles(id)`.execute(db);

	/**
	 * A vitrine do caixa.
	 *
	 * Só combo `active`, com a soma das partes já calculada. Rascunho invisível
	 * é critério da tarefa, e é uma view em vez de um `where` que cada tela
	 * precisa lembrar — a tela que esquecer vende um combo pela metade do preço
	 * que ainda estava sendo pensado.
	 */
	await sql`
		create view bundles_at_register as
		select
			b.id, b.name, b.price_cents, b.validity_days, b.highlight, b.created_at,
			coalesce(sum(i.list_cents * i.quantity), 0)::bigint as list_total_cents,
			coalesce(sum(i.list_cents * i.quantity), 0)::bigint - b.price_cents as savings_cents,
			count(i.id)::int as item_count
		from bundles b
		left join bundle_items i on i.bundle_id = b.id
		where b.status = 'active'
		group by b.id
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists bundles_at_register`.execute(db);
	await sql`alter table sales drop column if exists bundle_id`.execute(db);
	await db.schema.dropTable("bundle_items").ifExists().execute();
	await db.schema.dropTable("bundles").ifExists().execute();
}
