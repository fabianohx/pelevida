import { type Kysely, sql } from "kysely";

/**
 * NFS-e: a fila de emissão.
 *
 * O critério da tarefa é que **falha de nota nunca segure o fechamento de uma
 * venda**, e a forma de garantir isso é não emitir na hora. A venda grava uma
 * linha aqui e termina; quem emite é outro processo. A prefeitura fora do ar às
 * seis da tarde não pode ser motivo para a recepção não conseguir cobrar.
 *
 * É uma caixa de saída, e a fila é a garantia: enquanto a linha existe com
 * `status = 'pending'`, a nota ainda vai ser emitida. Emitir dentro da
 * transação da venda daria o oposto — ou a venda espera a prefeitura, ou a nota
 * some quando a transação volta atrás.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("invoices")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/** Uma nota por venda. Duas seriam dois documentos fiscais do mesmo fato. */
		.addColumn("sale_id", "uuid", (c) => c.notNull().unique().references("sales.id"))
		.addColumn("status", "text", (c) => c.notNull().defaultTo("pending"))
		/**
		 * A referência que o provedor devolve em todo webhook. Nossa, gerada
		 * antes de a chamada sair — sem ela, uma resposta perdida deixa uma nota
		 * emitida que ninguém consegue reencontrar.
		 */
		.addColumn("reference", "text", (c) => c.notNull().unique())
		.addColumn("provider_id", "text")
		.addColumn("numero", "text")
		.addColumn("codigo_verificacao", "text")
		.addColumn("url", "text")
		/** O XML, quando vier. Guardado porque a obrigação de guarda é da clínica. */
		.addColumn("xml", "text")
		.addColumn("attempts", "integer", (c) => c.notNull().defaultTo(0))
		/** Quando vale tentar de novo. Nulo quando não há retentativa marcada. */
		.addColumn("next_attempt_at", "timestamptz")
		.addColumn("last_error", "text")
		/**
		 * Se o erro é definitivo. Recusa da prefeitura por CNAE errado não
		 * melhora tentando de novo; prefeitura fora do ar melhora.
		 */
		.addColumn("permanent_failure", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("issued_at", "timestamptz")
		.addCheckConstraint(
			"invoices_status_known",
			sql`status in ('pending','processing','issued','failed','cancelled')`,
		)
		.execute();

	/**
	 * A fila de trabalho, indexada só pelo que está pendente.
	 *
	 * Mesma razão do índice parcial do financeiro: a fila é minúscula perto do
	 * histórico de notas emitidas, que só cresce.
	 */
	await sql`
		create index invoices_fila on invoices (next_attempt_at)
		where status in ('pending','failed') and not permanent_failure
	`.execute(db);

	await db.schema.createIndex("invoices_venda").on("invoices").column("sale_id").execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("invoices").ifExists().execute();
}
