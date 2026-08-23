import { type Kysely, sql } from "kysely";

/**
 * O painel de gráficos, **por clínica**.
 *
 * Por clínica e não por pessoa, ao contrário da grade de clientes: a escolha de
 * colunas é preferência de quem usa; o painel é uma decisão de gestão — a dona
 * monta o que a clínica acompanha, e todo mundo vê o mesmo número na segunda de
 * manhã.
 *
 * A tabela guarda **qual** gráfico e em que ordem. O que cada gráfico calcula
 * está em código, e é por isso que isto não é um construtor de fórmulas: não há
 * coluna para a fórmula.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("dashboard_widgets")
		/** O id do catálogo. Sem chave estrangeira: o catálogo vive em código. */
		.addColumn("catalog_id", "text", (c) => c.primaryKey())
		.addColumn("position", "integer", (c) => c.notNull())
		.addColumn("grouping", "text", (c) => c.notNull().defaultTo("dia"))
		.addColumn("period", "text", (c) => c.notNull().defaultTo("30d"))
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("dashboard_grouping_known", sql`grouping in ('dia','semana','mes')`)
		.addCheckConstraint("dashboard_period_known", sql`period in ('7d','30d','90d','12m')`)
		/**
		 * Duas posições iguais desenhariam duas ordens diferentes em dois
		 * carregamentos, e a clínica acharia que a tela "mexe sozinha".
		 */
		.addUniqueConstraint("dashboard_uma_posicao", ["position"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("dashboard_widgets").ifExists().execute();
}
