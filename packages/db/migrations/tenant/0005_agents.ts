import { type Kysely, sql } from "kysely";

/**
 * Agentes, capacidades e o registro de tudo que eles fizeram.
 *
 * `builtin` são os nossos: versionados, testados, não editáveis pela clínica.
 * `tenant` são os que a clínica cria. Os dois leem o mesmo acervo; só os
 * primeiros podem receber capacidade clínica.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`create type agent_provenance as enum ('builtin','tenant')`.execute(db);

	await db.schema
		.createTable("agents")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("provenance", sql`agent_provenance`, (c) => c.notNull())
		/** Chave estável dos embutidos: `engine.nightly`, `engine.reviewer`. */
		.addColumn("builtin_key", "text", (c) => c.unique())
		.addColumn("name", "text", (c) => c.notNull())
		/** Soma ao prompt-mestre do acervo. Nunca substitui. */
		.addColumn("prompt", "text", (c) => c.notNull().defaultTo(""))
		.addColumn("model", "text")
		.addColumn("enabled", "boolean", (c) => c.notNull().defaultTo(true))
		/** Teto duro por execução, imposto pelo runtime. Não é métrica. */
		.addColumn("token_budget", "integer", (c) => c.notNull().defaultTo(50_000))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/**
		 * Embutido tem chave; da clínica não tem. A restrição está aqui além do
		 * código porque é o que impede uma clínica de se declarar embutida
		 * escrevendo direto no banco.
		 */
		.addCheckConstraint(
			"agents_builtin_tem_chave",
			sql`(provenance = 'builtin') = (builtin_key is not null)`,
		)
		.execute();

	await db.schema
		.createTable("agent_capabilities")
		.addColumn("agent_id", "uuid", (c) => c.notNull().references("agents.id").onDelete("cascade"))
		/** De um catálogo fixo no código. Nunca texto livre. */
		.addColumn("capability", "text", (c) => c.notNull())
		.addColumn("granted_by", "uuid")
		.addColumn("granted_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addPrimaryKeyConstraint("agent_capabilities_pkey", ["agent_id", "capability"])
		.execute();

	await db.schema
		.createTable("agent_runs")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("agent_id", "uuid", (c) => c.notNull().references("agents.id"))
		.addColumn("started_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("finished_at", "timestamptz")
		.addColumn("outcome", "text")
		.addColumn("tokens_in", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("tokens_out", "integer", (c) => c.notNull().defaultTo(0))
		/**
		 * Gravado em toda execução, desde a primeira.
		 *
		 * A decisão 14 é "um número só" de mensalidade, e trabalho de agente é
		 * custo variável contra preço fixo. Quando alguém perguntar quanto uma
		 * clínica custa, a resposta tem que existir — medir a partir da pergunta
		 * é medir a partir do problema.
		 */
		.addColumn("cost_millicents", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("detail", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
		.addCheckConstraint(
			"agent_runs_outcome_known",
			sql`outcome is null or outcome in ('ok','budget_exceeded','error','blocked')`,
		)
		.execute();

	await db.schema
		.createIndex("agent_runs_agente_data")
		.on("agent_runs")
		.columns(["agent_id", "started_at desc"])
		.execute();

	await db.schema
		.createTable("agent_tool_calls")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("run_id", "uuid", (c) => c.notNull().references("agent_runs.id").onDelete("cascade"))
		.addColumn("capability", "text", (c) => c.notNull())
		.addColumn("args", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
		/**
		 * `false` = o agente pediu algo que não recebeu.
		 *
		 * Guardado, não descartado: prompt de clínica tentando repetidamente
		 * alcançar um trilho é exatamente o sinal que se quer ver, e ele some se
		 * a recusa não deixar rastro.
		 */
		.addColumn("permitted", "boolean", (c) => c.notNull())
		.addColumn("outcome", "text")
		.addColumn("called_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("agent_tool_calls_run")
		.on("agent_tool_calls")
		.columns(["run_id", "called_at"])
		.execute();

	await db.schema
		.createIndex("agent_tool_calls_recusadas")
		.on("agent_tool_calls")
		.columns(["permitted", "called_at"])
		.where(sql.ref("permitted"), "=", false)
		.execute();

	// Agora que `agents` existe, a coluna do acervo ganha a chave estrangeira.
	await sql`
		alter table knowledge_sources
		add constraint ks_agente_existe
		foreign key (agent_id) references agents(id) on delete cascade
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`alter table knowledge_sources drop constraint if exists ks_agente_existe`.execute(db);
	await db.schema.dropTable("agent_tool_calls").ifExists().execute();
	await db.schema.dropTable("agent_runs").ifExists().execute();
	await db.schema.dropTable("agent_capabilities").ifExists().execute();
	await db.schema.dropTable("agents").ifExists().execute();
	await sql`drop type if exists agent_provenance`.execute(db);
}
