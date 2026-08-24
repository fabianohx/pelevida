import { type Kysely, sql } from "kysely";

/**
 * De onde veio cada linha, e com que número ela veio de lá.
 *
 * A importação do Belle nasceu de uma vez só: entrava tudo numa transação e
 * **recusava** rodar numa clínica que já tivesse gente, porque uma segunda
 * rodada duplicaria o histórico — e histórico duplicado é indistinguível de
 * cliente que voltou, então o motor leria movimento onde não houve.
 *
 * Recusar resolve o dia da migração e mais nada. A clínica continua operando no
 * Belle enquanto experimenta o Pelevia, e o que ela precisa é reimportar na
 * semana seguinte sem virar duas clínicas.
 *
 * A chave para isso é guardar **o número que o sistema de origem usa**. Com ele
 * a segunda rodada encontra a linha e atualiza; sem ele, tudo que resta é
 * comparar nome, e comparar nome é como duas Marias viram uma.
 *
 * `source` junto de `external_id` porque um dia entra outro sistema, e o
 * cadastro 1042 do Belle não é o cadastro 1042 do Trinks.
 */

const TABELAS = ["clients", "professionals", "services", "attendances", "sales"] as const;

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	for (const t of TABELAS) {
		await db.schema.alterTable(t).addColumn("source", "text").execute();
		await db.schema.alterTable(t).addColumn("external_id", "text").execute();

		/**
		 * Parcial, e é o que faz a coluna ser adotável aos poucos: a linha que a
		 * clínica cadastrou à mão fica com `external_id` nulo e não briga com
		 * ninguém pelo índice. Nulo não é "sem origem conhecida ainda" — é
		 * "nasceu aqui".
		 */
		await sql`
			create unique index ${sql.id(`${t}_origem`)} on ${sql.id(t)} (source, external_id)
			where external_id is not null
		`.execute(db);

		/**
		 * As duas andam juntas ou nenhuma anda. `external_id` sem `source` é um
		 * número que não se sabe de onde é, e é exatamente o estado que faz a
		 * reimportação seguinte casar a linha errada.
		 */
		await sql`
			alter table ${sql.id(t)} add constraint ${sql.id(`${t}_origem_completa`)}
			check ((source is null) = (external_id is null))
		`.execute(db);
	}

	/**
	 * O histórico de importações, para a tela poder mostrar a última.
	 *
	 * Guarda o que foi pedido e o que aconteceu, não o arquivo. Guardar a
	 * planilha seria guardar a base de clientes duplicada, num lugar que ninguém
	 * lembra de incluir num pedido de exclusão de dados.
	 */
	await db.schema
		.createTable("import_runs")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("source", "text", (c) => c.notNull())
		/** O que a clínica marcou para trazer. */
		.addColumn("scope", "jsonb", (c) => c.notNull())
		.addColumn("outcome", "text", (c) => c.notNull())
		/** Criadas, atualizadas, adotadas e ignoradas, por tipo de objeto. */
		.addColumn("counts", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
		/** Em português de clínica. É o que a tela mostra quando dá errado. */
		.addColumn("detail", "text")
		.addColumn("started_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("finished_at", "timestamptz")
		.execute();

	await sql`
		alter table import_runs
			add constraint import_runs_desfecho_conhecido
				check (outcome in ('running', 'ok', 'failed'))
	`.execute(db);

	await sql`
		create index import_runs_recentes on import_runs (started_at desc)
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("import_runs").ifExists().execute();
	for (const t of TABELAS) {
		await sql`
			alter table ${sql.id(t)} drop constraint if exists ${sql.id(`${t}_origem_completa`)}
		`.execute(db);
		await sql`drop index if exists ${sql.id(`${t}_origem`)}`.execute(db);
		await db.schema.alterTable(t).dropColumn("external_id").execute();
		await db.schema.alterTable(t).dropColumn("source").execute();
	}
}
