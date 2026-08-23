import { type Kysely, sql } from "kysely";

/**
 * Contas a pagar e a receber, e a taxa do cartão.
 *
 * `fee_cents` é coluna própria, e não desconto embutido no valor: a maquininha
 * come 3% a 5% de tudo que passa nela, e uma clínica que não vê essa linha
 * decide preço sobre um faturamento que nunca existiu. Receita bruta menos taxa
 * é o número real, e ele só existe se a taxa for guardada separada.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("financial_entries")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("direction", "text", (c) => c.notNull())
		/** Nome livre, para quando não há cadastro do outro lado. */
		.addColumn("counterparty", "text")
		.addColumn("supplier_id", "uuid", (c) => c.references("suppliers.id"))
		.addColumn("client_id", "uuid", (c) => c.references("clients.id"))
		.addColumn("sale_id", "uuid", (c) => c.references("sales.id"))
		.addColumn("amount_cents", "bigint", (c) => c.notNull())
		/**
		 * A taxa da maquininha, sempre positiva e sempre separada. O líquido é
		 * `amount_cents - fee_cents`, e é ele que entra no caixa.
		 */
		.addColumn("fee_cents", "bigint", (c) => c.notNull().defaultTo(0))
		.addColumn("due_on", "date", (c) => c.notNull())
		.addColumn("settled_on", "date")
		.addColumn("method", "text")
		.addColumn("category", "text")
		.addColumn("note", "text")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("financial_entries_direcao", sql`direction in ('payable','receivable')`)
		.addCheckConstraint(
			"financial_entries_metodo",
			sql`method is null or method in ('pix','card','cash','boleto','transfer')`,
		)
		.addCheckConstraint("financial_entries_valor", sql`amount_cents > 0`)
		/** Taxa maior que o valor seria a maquininha cobrando mais que a venda. */
		.addCheckConstraint("financial_entries_taxa", sql`fee_cents >= 0 and fee_cents <= amount_cents`)
		/** Taxa só existe em cartão. Em Pix ou dinheiro, é erro de digitação. */
		.addCheckConstraint(
			"financial_entries_taxa_so_em_cartao",
			sql`fee_cents = 0 or method = 'card'`,
		)
		.execute();

	/**
	 * O índice parcial das pendentes.
	 *
	 * A consulta que roda toda hora é "o que vence e ainda não foi pago", e o
	 * conjunto pendente é uma fração pequena de um histórico que só cresce.
	 * Índice cheio faria o Postgres varrer anos de conta quitada para achar as
	 * trinta que importam hoje.
	 */
	await sql`
		create index financial_entries_pendentes on financial_entries (due_on, direction)
		where settled_on is null
	`.execute(db);

	await db.schema
		.createIndex("financial_entries_venda")
		.on("financial_entries")
		.column("sale_id")
		.execute();

	/**
	 * O fechamento do dia, com a conta à mostra.
	 *
	 * Bruto, taxa e líquido em colunas separadas porque `PRODUCT.md` manda todo
	 * número mostrar a conta. Um "entrou R$ 4.210" que não diz de onde saiu é
	 * um número que ninguém confere — e um que ninguém confere é um que
	 * ninguém percebe quando erra.
	 */
	await sql`
		create view daily_close as
		select
			settled_on as dia,
			sum(amount_cents) filter (where direction = 'receivable')::bigint as recebido_bruto,
			sum(fee_cents) filter (where direction = 'receivable')::bigint as taxas,
			(sum(amount_cents) filter (where direction = 'receivable')
			 - sum(fee_cents) filter (where direction = 'receivable'))::bigint as recebido_liquido,
			coalesce(sum(amount_cents) filter (where direction = 'payable'), 0)::bigint as pago,
			(coalesce(sum(amount_cents) filter (where direction = 'receivable'), 0)
			 - coalesce(sum(fee_cents) filter (where direction = 'receivable'), 0)
			 - coalesce(sum(amount_cents) filter (where direction = 'payable'), 0))::bigint as saldo
		from financial_entries
		where settled_on is not null
		group by settled_on
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists daily_close`.execute(db);
	await db.schema.dropTable("financial_entries").ifExists().execute();
}
