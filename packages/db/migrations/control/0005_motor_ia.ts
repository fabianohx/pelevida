import { type Kysely, sql } from "kysely";

/**
 * O catálogo de motores de IA, e o ponteiro de cada clínica para um deles.
 *
 * Mesma forma de `datasources`: uma linha por motor, com `secret_ref` no lugar
 * da chave, e a clínica apontando por id. O motivo é o mesmo — trocar o motor
 * de uma clínica passa a ser um `update` de uma linha, e a credencial continua
 * fora do Postgres.
 *
 * **Quem escolhe é a plataforma, não a clínica.** É a decisão 14 (preço único)
 * levada a sério: botão que gasta dinheiro da plataforma não fica na mão de
 * quem não paga a conta. Por isso o catálogo mora no banco de **controle** e
 * não no schema da clínica, e por isso não existe tela para ele.
 *
 * `llm_engine_id` nasce **nulo e continua podendo ser nulo**. Nulo quer dizer
 * "usa o motor padrão da plataforma", que mora em `LLM_ENGINE_PADRAO`. Isso
 * dispensa o ciclo de três releases da regra 8 — não há backfill a fazer — e
 * mantém o padrão num lugar só, em vez de copiado para toda linha, onde mudá-lo
 * viraria um `update` na frota inteira.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("llm_engines")
		/** Legível de propósito: `anthropic-haiku` aparece em log e em relatório de custo. */
		.addColumn("id", "text", (c) => c.primaryKey())
		/**
		 * Só `anthropic` porque só existe um adaptador de chat. Abrir para
		 * `openai_chat` é esta linha mais o adaptador — e enquanto o adaptador
		 * não existe, o banco recusar a linha é melhor que aceitar uma
		 * configuração que estoura na primeira noite.
		 */
		.addColumn("kind", "text", (c) => c.notNull())
		/** Nulo usa o endereço padrão do SDK. Preenchido aponta para proxy ou região. */
		.addColumn("base_url", "text")
		.addColumn("model", "text", (c) => c.notNull())
		/** Chave no gerenciador de segredo. Nunca a chave. */
		.addColumn("secret_ref", "text", (c) => c.notNull())
		/**
		 * Dólares por milhão de tokens, quatro números.
		 *
		 * No banco e não em tabela no código pelo motivo que o próprio adaptador
		 * já registra: preço muda, e tabela desatualizada não quebra nada — só
		 * faz o relatório de custo mentir, que é pior que não ter relatório.
		 */
		.addColumn("price_in", "numeric(12, 6)", (c) => c.notNull())
		.addColumn("price_out", "numeric(12, 6)", (c) => c.notNull())
		.addColumn("price_cache_read", "numeric(12, 6)", (c) => c.notNull())
		.addColumn("price_cache_write", "numeric(12, 6)", (c) => c.notNull())
		.addColumn("status", "text", (c) => c.notNull().defaultTo("active"))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.alterTable("llm_engines")
		.addCheckConstraint("llm_engines_kind_conhecido", sql`kind in ('anthropic')`)
		.execute();

	/**
	 * `retired` em vez de apagar: a execução de ontem aponta para o motor de
	 * ontem, e o relatório de custo do mês precisa dele para explicar a conta.
	 */
	await db.schema
		.alterTable("llm_engines")
		.addCheckConstraint("llm_engines_status_conhecido", sql`status in ('active', 'retired')`)
		.execute();

	/** Preço negativo é erro de digitação, e o sintoma seria crédito no relatório. */
	await db.schema
		.alterTable("llm_engines")
		.addCheckConstraint(
			"llm_engines_preco_nao_negativo",
			sql`price_in >= 0 and price_out >= 0 and price_cache_read >= 0 and price_cache_write >= 0`,
		)
		.execute();

	await db.schema
		.alterTable("tenants")
		.addColumn("llm_engine_id", "text", (c) => c.references("llm_engines.id"))
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("tenants").dropColumn("llm_engine_id").execute();
	await db.schema.dropTable("llm_engines").execute();
}
