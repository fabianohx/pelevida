import { type Kysely, sql } from "kysely";

/**
 * Venda.
 *
 * O critério da tarefa é "cancelada e suspensa ficam fora da receita **em todo
 * lugar**", e "em todo lugar" não se garante com disciplina. Aqui isso é
 * estrutura: uma coluna gerada pelo banco diz se a venda conta, e a view
 * `sales_revenue` é o único caminho para somar dinheiro. Quem escrever um
 * `sum()` novo vai escrever contra a view, porque é ela que está no
 * repositório — e o script de CI recusa `from sales` fora dele.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("sales")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("sold_by", "uuid", (c) => c.references("professionals.id"))
		.addColumn("sold_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("gross_cents", "bigint", (c) => c.notNull())
		.addColumn("discount_cents", "bigint", (c) => c.notNull().defaultTo(0))
		.addColumn("net_cents", "bigint", (c) => c.notNull())
		.addColumn("status", "text", (c) => c.notNull().defaultTo("confirmed"))
		/**
		 * O texto de situação como veio do Belle, quando a venda é importada.
		 * Guardado cru porque a tradução é uma interpretação, e reconciliar
		 * histórico exige poder voltar ao que o outro sistema dizia.
		 */
		.addColumn("imported_status", "text")
		.addColumn("cancelled_at", "timestamptz")
		.addColumn("cancel_reason", "text")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("sales_status_known", sql`status in ('confirmed','cancelled','suspended')`)
		/** A aritmética fecha, ou a linha não entra. */
		.addCheckConstraint("sales_fecha_a_conta", sql`net_cents = gross_cents - discount_cents`)
		.addCheckConstraint(
			"sales_sem_negativo",
			sql`gross_cents >= 0 and discount_cents >= 0 and net_cents >= 0`,
		)
		.execute();

	/**
	 * A regra de receita, escrita uma vez e computada pelo banco.
	 *
	 * Coluna gerada e não gatilho: gatilho pode ser desabilitado, coluna gerada
	 * não. E não pode ser preenchida à mão, então não existe caminho para uma
	 * venda cancelada se declarar receita.
	 */
	await sql`
		alter table sales add column counts_as_revenue boolean
		generated always as (status = 'confirmed') stored
	`.execute(db);

	await db.schema
		.createIndex("sales_cliente")
		.on("sales")
		.columns(["client_id", "sold_at desc"])
		.execute();
	await sql`
		create index sales_receita on sales (sold_at) where counts_as_revenue
	`.execute(db);

	await db.schema
		.createTable("sale_items")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("sale_id", "uuid", (c) => c.notNull().references("sales.id").onDelete("cascade"))
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("service_id", "uuid", (c) => c.references("services.id"))
		.addColumn("product_id", "uuid", (c) => c.references("products.id"))
		/** Congelado na venda: renomear o serviço amanhã não reescreve o recibo. */
		.addColumn("description", "text", (c) => c.notNull())
		.addColumn("quantity", "integer", (c) => c.notNull().defaultTo(1))
		.addColumn("unit_cents", "bigint", (c) => c.notNull())
		.addColumn("discount_cents", "bigint", (c) => c.notNull().defaultTo(0))
		.addColumn("net_cents", "bigint", (c) => c.notNull())
		/** Só para pacote: quantas sessões este item concedeu. */
		.addColumn("sessions", "integer")
		.addCheckConstraint(
			"sale_items_kind_known",
			sql`kind in ('service','product','package','membership')`,
		)
		.addCheckConstraint("sale_items_quantidade", sql`quantity >= 1`)
		.addCheckConstraint(
			"sale_items_fecha_a_conta",
			sql`net_cents = unit_cents * quantity - discount_cents`,
		)
		.addCheckConstraint("sale_items_sem_negativo", sql`net_cents >= 0`)
		/**
		 * Pacote sem serviço e sem sessão é crédito sem lastro. A regra existe
		 * no domínio e também aqui, porque a importação de histórico não passa
		 * pelo domínio.
		 */
		.addCheckConstraint(
			"sale_items_pacote_tem_lastro",
			sql`kind <> 'package' or (service_id is not null and sessions >= 1)`,
		)
		.execute();

	await db.schema.createIndex("sale_items_venda").on("sale_items").column("sale_id").execute();

	/**
	 * O único lugar de onde se soma dinheiro.
	 *
	 * Uma view e não uma convenção: consulta nova escrita contra `sales` teria
	 * que lembrar do filtro, e a que esquecer vai ser a do relatório que a
	 * clínica usa para decidir preço.
	 */
	await sql`
		create view sales_revenue as
		select id, client_id, sold_by, sold_at, gross_cents, discount_cents, net_cents
		from sales where counts_as_revenue
	`.execute(db);

	await sql`
		create view sale_items_revenue as
		select i.*, s.client_id, s.sold_at
		from sale_items i join sales s on s.id = i.sale_id
		where s.counts_as_revenue
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists sale_items_revenue`.execute(db);
	await sql`drop view if exists sales_revenue`.execute(db);
	await db.schema.dropTable("sale_items").ifExists().execute();
	await db.schema.dropTable("sales").ifExists().execute();
}
