import { type Kysely, sql } from "kysely";

/**
 * Estoque por lote, com validade.
 *
 * Não é opcional neste nicho: toxina e preenchedor são caros, vencem, e
 * rastreabilidade é cobrada. Um alerta de validade é dinheiro com prazo, não
 * decoração.
 *
 * `qty_on_hand` **não é coluna**: é a soma de `stock_movements`, pela mesma
 * razão do saldo de pacote e do crédito de mensalidade. Aqui a divergência é
 * pior que as outras — um saldo errado manda a profissional buscar um frasco
 * que não existe, com a cliente na maca.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("stock_lots")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("product_id", "uuid", (c) => c.notNull().references("products.id"))
		.addColumn("lot_code", "text", (c) => c.notNull())
		/** Nulo = não vence. Insumo descartável existe. */
		.addColumn("expires_on", "date")
		.addColumn("unit_cost_cents", "bigint")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/** O mesmo lote do mesmo produto entra uma vez; reentrada é movimento. */
		.addUniqueConstraint("stock_lots_um_por_produto", ["product_id", "lot_code"])
		.execute();

	/**
	 * Quanto avisar antes de acabar. Por produto, porque a régua é diferente
	 * para toxina e para luva.
	 */
	await sql`alter table products add column minimum_qty numeric(12,3) not null default 0`.execute(
		db,
	);

	await db.schema
		.createTable("stock_movements")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("lot_id", "uuid", (c) => c.notNull().references("stock_lots.id"))
		.addColumn("kind", "text", (c) => c.notNull())
		/** Com sinal: entrada positiva, saída negativa. */
		.addColumn("qty", sql`numeric(12,3)`, (c) => c.notNull())
		/** Quando a saída veio de um atendimento. */
		.addColumn("attendance_id", "uuid", (c) => c.references("attendances.id"))
		/** Quando a saída veio de uma venda de produto. */
		.addColumn("sale_id", "uuid", (c) => c.references("sales.id"))
		.addColumn("occurred_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("note", "text")
		.addCheckConstraint(
			"stock_movements_kind_known",
			sql`kind in ('purchase','consumption','adjustment','loss')`,
		)
		/**
		 * Compra entra, consumo e perda saem. Ajuste é o único que pode ir para
		 * os dois lados — é para isso que ele existe.
		 */
		.addCheckConstraint(
			"stock_movements_sinal",
			sql`(kind = 'purchase' and qty > 0)
			 or (kind in ('consumption','loss') and qty < 0)
			 or (kind = 'adjustment')`,
		)
		.execute();

	await db.schema
		.createIndex("stock_movements_lote")
		.on("stock_movements")
		.columns(["lot_id", "occurred_at"])
		.execute();

	/**
	 * O saldo por lote, com o que a tela precisa para decidir a atenção.
	 *
	 * `sem_estoque`, `acabando` e `vence_em_60` saem calculados: as três são a
	 * manchete da tela de estoque, e calcular na aplicação faria cada tela
	 * chegar num número diferente.
	 */
	await sql`
		create view stock_balances as
		select
			l.id, l.product_id, p.name as product_name, l.lot_code, l.expires_on,
			l.unit_cost_cents, l.created_at,
			coalesce(sum(m.qty), 0)::numeric(12,3) as qty_on_hand,
			p.minimum_qty,
			(coalesce(sum(m.qty), 0) <= 0) as sem_estoque,
			(coalesce(sum(m.qty), 0) > 0 and coalesce(sum(m.qty), 0) <= p.minimum_qty) as acabando,
			(l.expires_on is not null
			 and l.expires_on <= current_date + 60
			 and coalesce(sum(m.qty), 0) > 0) as vence_em_60,
			(l.expires_on is not null and l.expires_on < current_date) as vencido
		from stock_lots l
		join products p on p.id = l.product_id
		left join stock_movements m on m.lot_id = l.id
		group by l.id, p.name, p.minimum_qty
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists stock_balances`.execute(db);
	await db.schema.dropTable("stock_movements").ifExists().execute();
	await db.schema.dropTable("stock_lots").ifExists().execute();
	await sql`alter table products drop column if exists minimum_qty`.execute(db);
}
