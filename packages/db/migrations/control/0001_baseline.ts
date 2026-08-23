import { type Kysely, sql } from "kysely";

/**
 * Baseline do banco de controle.
 *
 * Este banco sabe **onde** cada clínica mora e **quem** pode entrar. Ele não
 * sabe nada sobre cliente, atendimento ou dinheiro — isso vive no schema da
 * clínica, dentro do shard dela. `control-schema.integration.test.ts` trava
 * essa fronteira com um inventário exato de colunas.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	// `users.email` é citext: e-mail não diferencia maiúscula, e lembrar de
	// comparar com lower() em toda consulta é o tipo de coisa que falha uma vez.
	await sql`create extension if not exists citext`.execute(db);

	await db.schema
		.createTable("datasources")
		.addColumn("id", "text", (c) => c.primaryKey()) // 'shard-01'
		.addColumn("host", "text", (c) => c.notNull())
		.addColumn("port", "integer", (c) => c.notNull().defaultTo(5432))
		.addColumn("database", "text", (c) => c.notNull())
		// Chave no gerenciador de segredo. A senha nunca é guardada aqui.
		.addColumn("secret_ref", "text", (c) => c.notNull())
		.addColumn("region", "text")
		.addColumn("status", "text", (c) => c.notNull().defaultTo("active"))
		.addColumn("accepting_new", "boolean", (c) => c.notNull().defaultTo(true))
		.addColumn("max_tenants", "integer", (c) => c.notNull().defaultTo(300))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint(
			"datasources_status_known",
			sql`status in ('active','draining','readonly','offline')`,
		)
		.execute();

	await db.schema
		.createTable("tenants")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("datasource_id", "text", (c) => c.notNull().references("datasources.id"))
		.addColumn("schema_name", "text", (c) => c.notNull())
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("cnpj", "text") // da clínica, não de cliente
		.addColumn("timezone", "text", (c) => c.notNull().defaultTo("America/Sao_Paulo"))
		.addColumn("status", "text", (c) => c.notNull().defaultTo("active"))
		// estado da mudança de shard
		.addColumn("moving_to", "text", (c) => c.references("datasources.id"))
		.addColumn("write_frozen_at", "timestamptz")
		// Sobe a cada mudança de localização; é o que invalida o cache.
		.addColumn("location_version", "integer", (c) => c.notNull().defaultTo(1))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		/**
		 * O nome do schema entra em `SET LOCAL search_path`, que não aceita
		 * parâmetro — vai concatenado. Esta restrição é o que impede um nome
		 * com ponto-e-vírgula de sequer existir para ser concatenado depois.
		 * `assertValidSchemaName` repete a checagem no código, e as duas existem
		 * de propósito: a do banco não pode ser esquecida num caminho novo.
		 */
		.addCheckConstraint("tenants_schema_name_shape", sql`schema_name ~ '^clinic_[0-9a-f]{6}$'`)
		.addCheckConstraint(
			"tenants_status_known",
			sql`status in ('active','suspended','migrating','closed')`,
		)
		.addUniqueConstraint("tenants_datasource_schema_unique", ["datasource_id", "schema_name"])
		.execute();

	// Global porque a autenticação acontece antes de saber qual clínica é, e
	// porque uma pessoa pode trabalhar em duas clínicas — talvez em shards
	// diferentes.
	await db.schema
		.createTable("users")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("email", sql`citext`, (c) => c.notNull().unique())
		.addColumn("password_hash", "text")
		.addColumn("name", "text", (c) => c.notNull())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createTable("user_tenant_access")
		.addColumn("user_id", "uuid", (c) => c.notNull().references("users.id").onDelete("cascade"))
		.addColumn("tenant_id", "uuid", (c) => c.notNull().references("tenants.id").onDelete("cascade"))
		.addColumn("role", "text", (c) => c.notNull())
		.addPrimaryKeyConstraint("user_tenant_access_pkey", ["user_id", "tenant_id"])
		.addCheckConstraint(
			"user_tenant_access_role_known",
			sql`role in ('owner','manager','receptionist','professional')`,
		)
		.execute();

	// Fornecedor chama a gente sem saber o que é shard ou schema.
	await db.schema
		.createTable("external_refs")
		.addColumn("provider", "text", (c) => c.notNull()) // asaas|meta|focus_nfe
		.addColumn("external_id", "text", (c) => c.notNull())
		.addColumn("tenant_id", "uuid", (c) => c.notNull().references("tenants.id"))
		.addPrimaryKeyConstraint("external_refs_pkey", ["provider", "external_id"])
		.execute();

	/**
	 * Estado da orquestração de uma migração pela frota.
	 *
	 * `schema_migrations` de propósito NÃO mora aqui: ele vive no `public` de
	 * cada shard, porque o único registro confiável do DDL que rodou num banco
	 * é uma tabela dentro daquele banco. Aqui fica a orquestração; lá, a
	 * realidade.
	 */
	await db.schema
		.createTable("migration_runs")
		.addColumn("version", "text", (c) => c.notNull())
		.addColumn("datasource_id", "text", (c) => c.notNull().references("datasources.id"))
		.addColumn("status", "text", (c) => c.notNull())
		.addColumn("schemas_total", "integer")
		.addColumn("schemas_done", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("started_at", "timestamptz")
		.addColumn("finished_at", "timestamptz")
		.addColumn("error", "text")
		.addPrimaryKeyConstraint("migration_runs_pkey", ["version", "datasource_id"])
		.addCheckConstraint(
			"migration_runs_status_known",
			sql`status in ('pending','running','done','failed')`,
		)
		.execute();

	// Só contador agregado. Nenhum dado pessoal sai de um shard.
	await db.schema
		.createTable("platform_audit")
		.addColumn("id", "bigserial", (c) => c.primaryKey())
		.addColumn("tenant_id", "uuid", (c) => c.notNull().references("tenants.id"))
		.addColumn("observed_on", "date", (c) => c.notNull())
		.addColumn("metric", "text", (c) => c.notNull())
		.addColumn("value", "numeric", (c) => c.notNull())
		.execute();

	await db.schema
		.createIndex("platform_audit_tenant_day")
		.on("platform_audit")
		.columns(["tenant_id", "observed_on"])
		.execute();

	await db.schema
		.createIndex("tenants_datasource")
		.on("tenants")
		.columns(["datasource_id"])
		.execute();

	await db.schema
		.createIndex("external_refs_tenant")
		.on("external_refs")
		.columns(["tenant_id"])
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	// Ordem inversa das dependências.
	for (const tabela of [
		"platform_audit",
		"migration_runs",
		"external_refs",
		"user_tenant_access",
		"users",
		"tenants",
		"datasources",
	]) {
		await db.schema.dropTable(tabela).ifExists().execute();
	}
}
