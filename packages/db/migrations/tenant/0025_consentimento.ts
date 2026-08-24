import { type Kysely, sql } from "kysely";

/**
 * Os links de consentimento de contato.
 *
 * `clients.consent_contact` sempre existiu e o guarda-corpo sempre o exigiu,
 * mas **nada no produto conseguia marcá-lo**: a coluna era lida em cinco
 * lugares e escrita em nenhum, fora a anonimização, que só a apaga. Numa base
 * importada do Belle — que não exporta essa coluna — isso significa o motor
 * detectar oportunidade para 1.365 pessoas e bloquear as 1.365.
 *
 * A tabela guarda **o resumo do token, nunca o token**. O link aparece em log
 * de servidor, em histórico de navegador e na prévia do WhatsApp; guardar o
 * valor cru seria guardar a chave junto da fechadura. Mesmo tratamento de
 * senha.
 *
 * Guarda também a **decisão**, e não só o "sim". Uma tabela que só registra
 * consentimento concedido não sabe a diferença entre quem recusou e quem nunca
 * abriu o link — e são coisas muito diferentes na hora de mandar o segundo.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("consent_links")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id").onDelete("cascade"))
		/** SHA-256 do token. `unique` porque é por ele que a página pública acha a linha. */
		.addColumn("token_hash", "bytea", (c) => c.notNull().unique())
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addColumn("expires_at", "timestamptz", (c) => c.notNull())
		.addColumn("decided_at", "timestamptz")
		.addColumn("decision", "text")
		.execute();

	/**
	 * A decisão e o momento dela andam juntos ou nenhum anda. Decisão sem data
	 * não é prova de nada, e data sem decisão é uma linha que a tela não sabe
	 * mostrar.
	 */
	await sql`
		alter table consent_links add constraint consent_links_decisao_completa
			check ((decided_at is null) = (decision is null))
	`.execute(db);

	await sql`
		alter table consent_links add constraint consent_links_decisao_conhecida
			check (decision is null or decision in ('granted', 'refused'))
	`.execute(db);

	/**
	 * Um link **aberto** por cliente. Mandar o segundo link antes de o primeiro
	 * ser respondido daria duas provas possíveis para a mesma pergunta, e a
	 * clínica não saberia qual delas a pessoa leu.
	 */
	await sql`
		create unique index consent_links_um_aberto on consent_links (client_id)
		where decided_at is null
	`.execute(db);

	/** Quem já respondeu o quê, para a tela contar sem varrer a tabela. */
	await sql`
		create index consent_links_decididos on consent_links (decided_at desc)
		where decided_at is not null
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("consent_links").execute();
}
