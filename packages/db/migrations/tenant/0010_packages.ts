import { type Kysely, sql } from "kysely";

/**
 * Pacote de sessões.
 *
 * O critério da tarefa é "sessão baixa no atendimento, **nunca** na marcação",
 * e a forma de garantir isso não é lembrar: é não haver como. O consumo é uma
 * linha em `package_consumptions` que **exige** um `attendance_id`. Sem
 * atendimento gravado não existe linha de consumo — não por disciplina, por
 * chave estrangeira.
 *
 * `sessions_used` não é coluna. É a contagem do razão. Contador denormalizado
 * erra em silêncio, e o erro aqui é a cliente ficando sem uma sessão que
 * pagou — descoberto na recepção, com ela na frente.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("packages")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		/** De qual item de venda veio. Nulo em pacote de cortesia ou importado. */
		.addColumn("sale_item_id", "uuid", (c) => c.references("sale_items.id"))
		.addColumn("service_id", "uuid", (c) => c.notNull().references("services.id"))
		.addColumn("sessions_total", "integer", (c) => c.notNull())
		/**
		 * Nulo = não vence. Vencimento é a exceção, não a regra: pacote que
		 * vence sem aviso é reclamação garantida, e a clínica é quem escolhe.
		 */
		.addColumn("expires_at", "date")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("packages_tem_sessao", sql`sessions_total >= 1`)
		.execute();

	await db.schema
		.createIndex("packages_cliente")
		.on("packages")
		.columns(["client_id", "service_id"])
		.execute();

	/**
	 * O razão do consumo.
	 *
	 * `attendance_id` é obrigatório e único: uma sessão por atendimento, e
	 * nenhum consumo sem atendimento. É esta linha que impede a marcação de
	 * gastar sessão — a marcação não tem atendimento para apontar.
	 *
	 * `on delete cascade` no atendimento não existe de propósito: atendimento
	 * documentado já não pode ser apagado (Task 16), e apagar consumo de
	 * pacote seria devolver sessão sem ninguém decidir isso.
	 */
	await db.schema
		.createTable("package_consumptions")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("package_id", "uuid", (c) => c.notNull().references("packages.id"))
		.addColumn("attendance_id", "uuid", (c) => c.notNull().unique().references("attendances.id"))
		.addColumn("consumed_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("package_consumptions_pacote")
		.on("package_consumptions")
		.column("package_id")
		.execute();

	/**
	 * O saldo, calculado e não guardado.
	 *
	 * Toda tela e toda regra lê daqui. Um `sessions_used` mantido à mão
	 * divergiria do razão no primeiro caminho novo que esquecesse de
	 * incrementá-lo, e a divergência aparece como sessão sumida.
	 */
	await sql`
		create view package_balances as
		select
			p.id, p.client_id, p.service_id, p.sale_item_id,
			p.sessions_total, p.expires_at, p.created_at,
			count(c.id)::int as sessions_used,
			p.sessions_total - count(c.id)::int as sessions_left,
			(p.expires_at is not null and p.expires_at < current_date) as expired
		from packages p
		left join package_consumptions c on c.package_id = p.id
		group by p.id
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop view if exists package_balances`.execute(db);
	await db.schema.dropTable("package_consumptions").ifExists().execute();
	await db.schema.dropTable("packages").ifExists().execute();
}
