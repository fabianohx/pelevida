import { type Kysely, sql } from "kysely";

/**
 * De uma secretária para uma frota.
 *
 * Até aqui o agente de conversa era singular por construção: `0029_atendimento`
 * criou um índice único parcial sobre `role = 'atendimento'`, e o módulo inteiro
 * foi desenhado em cima dessa linha única. A clínica passa a montar os dela —
 * cada um com o próprio acervo, o próprio jeito de falar e as próprias regras.
 *
 * **A invariante que importa não some, ela muda de lugar.** O que não pode
 * existir é *duas vozes no mesmo número*: uma cliente recebendo duas respostas é
 * o defeito que ninguém percebe até acontecer com alguém conhecido. Isso deixa
 * de ser uma propriedade do papel e passa a ser uma propriedade do canal —
 * `serves_channel`, com o mesmo índice único parcial de sempre.
 *
 * Aditiva do começo ao fim, na ordem da regra 8: adiciona, preenche, restringe.
 * O `update` do backfill preenche coluna nova em linha que já existe; ele não
 * semeia nada, e é por isso que `check-migracao-sem-dado.py` só recusa `insert`.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	// ── quem atende o canal ───────────────────────────────────────────

	await db.schema
		.alterTable("agents")
		.addColumn("serves_channel", "boolean", (c) => c.notNull().defaultTo(false))
		.execute();

	/**
	 * A secretária que já existia continua sendo quem atende.
	 *
	 * Em schema recém-provisionado não há linha nenhuma e o update não faz nada,
	 * que é exatamente o que se quer: o primeiro agente nasce no primeiro uso da
	 * tela, como o do gestor.
	 */
	await sql`update agents set serves_channel = true where role = 'atendimento'`.execute(db);

	await sql`
		create unique index agents_um_no_canal on agents (serves_channel)
		where serves_channel
	`.execute(db);

	/** Preenchido, e só então o índice antigo sai. */
	await sql`drop index if exists agents_um_atendimento`.execute(db);

	// ── de quem é a conversa ──────────────────────────────────────────

	/**
	 * Nulo é o que já está gravado: enquanto havia um agente só, não havia o que
	 * perguntar. Sem esta coluna, o ensaio de um agente apareceria na tela de
	 * outro — `ultimoEnsaio` traria a conversa mais recente da clínica inteira.
	 */
	await db.schema
		.alterTable("conversations")
		.addColumn("agent_id", "uuid", (c) => c.references("agents.id").onDelete("set null"))
		.execute();

	await sql`
		create index conversations_do_agente on conversations (agent_id, last_at desc)
		where origin = 'ensaio'
	`.execute(db);

	// ── o jeito de falar, em duas camadas ─────────────────────────────

	/**
	 * Nulo = camada da clínica, herdada por todo agente; preenchido = camada
	 * privada, que **soma**. É o mesmo desenho de `knowledge_sources.agent_id`,
	 * de propósito: duas formas diferentes de dizer "isto é só deste agente"
	 * seriam duas consultas para manter em acordo.
	 *
	 * E é o que preserva o que já está gravado: os exemplos de quem tinha um
	 * agente só continuam valendo para todos.
	 */
	await db.schema
		.alterTable("style_examples")
		.addColumn("agent_id", "uuid", (c) => c.references("agents.id").onDelete("cascade"))
		.execute();

	await db.schema
		.createIndex("se_do_agente")
		.on("style_examples")
		.columns(["agent_id", "approved", "pinned"])
		.execute();

	// ── as regras: o que fazer e o que não fazer ──────────────────────

	/**
	 * Do lado da dona, uma lista que ela liga e desliga; do lado do prompt, um
	 * bloco estável, dentro do prefixo cacheado.
	 *
	 * **Linha, e não parágrafo dentro do prompt livre.** É a mesma razão pela
	 * qual a evidência do card do Radar é par e não frase: o que se liga e
	 * desliga sozinho pode ser comparado — desligar um "nunca" e mandar a mesma
	 * pergunta responde o que uma edição de texto corrido nunca responde.
	 *
	 * `active` em vez de apagar: a regra desligada é o outro lado do experimento,
	 * e apagá-la obrigaria a redigitá-la para voltar atrás.
	 *
	 * **Isto não concede nada.** Autonomia é da plataforma, por tipo de mensagem
	 * — a regra 10 —, e nenhuma linha desta tabela alcança o guarda-corpo. Um
	 * "sempre envie sem perguntar" é texto num prompt que já foi contradito
	 * pelos trilhos, que entram depois.
	 */
	await db.schema
		.createTable("agent_rules")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("agent_id", "uuid", (c) => c.notNull().references("agents.id").onDelete("cascade"))
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("body", "text", (c) => c.notNull())
		.addColumn("active", "boolean", (c) => c.notNull().defaultTo(true))
		/** A ordem em que a dona as escreveu. Ela lê a lista; o modelo também. */
		.addColumn("ordinal", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("agent_rules_especie_conhecida", sql`kind in ('do','dont')`)
		.addCheckConstraint("agent_rules_corpo_nao_vazio", sql`length(btrim(body)) > 0`)
		.execute();

	/** A leitura do prompt: as ligadas deste agente, na ordem. */
	await sql`
		create index agent_rules_ligadas on agent_rules (agent_id, kind, ordinal)
		where active
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("agent_rules").ifExists().execute();

	await sql`drop index if exists se_do_agente`.execute(db);
	await db.schema.alterTable("style_examples").dropColumn("agent_id").execute();

	await sql`drop index if exists conversations_do_agente`.execute(db);
	await db.schema.alterTable("conversations").dropColumn("agent_id").execute();

	await sql`
		create unique index agents_um_atendimento on agents (role)
		where role = 'atendimento'
	`.execute(db);
	await sql`drop index if exists agents_um_no_canal`.execute(db);
	await db.schema.alterTable("agents").dropColumn("serves_channel").execute();
}
