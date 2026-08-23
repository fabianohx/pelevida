import { type Kysely, sql } from "kysely";

/**
 * Canais de mensagem e o aceite de risco.
 *
 * O `check` deste arquivo é o assunto todo: **um canal de QR sem aceite de
 * risco não existe como linha**. Não é a tela que impede — é o banco. A tela
 * pode ter um bug, um script pode inserir direto, uma migração pode copiar
 * dados; o `check` sobrevive aos três.
 *
 * O motivo é assimétrico: número de WhatsApp banido **não é recuperado**. A
 * clínica está apostando o número que os clientes dela têm salvo, e essa aposta
 * não pode acontecer por acidente.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("channels")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("kind", "text", (c) => c.notNull())
		.addColumn("phone_e164", "text", (c) => c.notNull())
		/**
		 * O id do número do lado do provedor (`phone_number_id`, na Meta). É o que
		 * vem no webhook, e é por ele que `external_refs` acha a clínica.
		 */
		.addColumn("provider_id", "text")
		/** Credenciais cifradas em repouso, como as do Google. Nunca logadas. */
		.addColumn("credentials", "jsonb")
		.addColumn("status", "text", (c) => c.notNull().defaultTo("disconnected"))
		.addColumn("status_detail", "text")
		/** Desde quando o número está em uso. Alimenta a rampa de aquecimento. */
		.addColumn("live_since", "date")
		.addColumn("sent_today", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("sent_today_on", "date")
		// ── o aceite de risco ──
		.addColumn("risk_ack_at", "timestamptz")
		.addColumn("risk_ack_by", "uuid")
		.addColumn("risk_ack_ip", sql`inet`)
		/** A versão do texto aceito, e o hash dele. */
		.addColumn("risk_text_version", "integer")
		.addColumn("risk_text_hash", "bytea")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("channels_kind_known", sql`kind in ('whatsapp_cloud','whatsapp_qr')`)
		.addCheckConstraint(
			"channels_status_known",
			sql`status in ('disconnected','connecting','connected','suspended','banned')`,
		)
		/**
		 * A linha central deste arquivo.
		 *
		 * Canal de QR exige aceite completo: quando, quem, de onde, e o hash do
		 * texto exato. Sem os cinco, a linha não entra — e sem a linha, não há
		 * canal para enviar.
		 */
		.addCheckConstraint(
			"channels_qr_exige_aceite",
			sql`kind <> 'whatsapp_qr' or (
				risk_ack_at is not null
				and risk_ack_by is not null
				and risk_ack_ip is not null
				and risk_text_version is not null
				and risk_text_hash is not null
			)`,
		)
		/** Um canal por número. Dois seriam duas sessões brigando pela mesma conta. */
		.addUniqueConstraint("channels_um_por_numero", ["phone_e164"])
		.execute();

	/**
	 * O texto de risco, versionado.
	 *
	 * Guardado inteiro, não referenciado: para provar o que a clínica aceitou no
	 * dia em que aceitou, o texto daquele dia precisa existir daquele jeito. Uma
	 * referência a "a versão atual" prova o que está escrito hoje.
	 */
	await db.schema
		.createTable("risk_texts")
		.addColumn("version", "integer", (c) => c.primaryKey())
		.addColumn("body", "text", (c) => c.notNull())
		.addColumn("hash", "bytea", (c) => c.notNull().unique())
		.addColumn("published_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	/**
	 * Somente inserção: um texto de risco editado depois do aceite prova o que
	 * quisermos que ele prove, que é o mesmo que não provar nada.
	 */
	await sql`
		create or replace function risk_texts_somente_insercao() returns trigger as $$
		begin
			raise exception
				'risk_texts é somente inserção: % não é permitido. Publique uma versão nova.', tg_op;
		end;
		$$ language plpgsql
	`.execute(db);

	await sql`
		create trigger risk_texts_imutavel
		before update or delete or truncate on risk_texts
		for each statement execute function risk_texts_somente_insercao()
	`.execute(db);

	/**
	 * O id da mensagem do lado do provedor.
	 *
	 * Aditivo e nulo: mensagem já enviada antes desta coluna existir continua
	 * válida, só não recebe evento de entrega. Sem ele, o webhook chega com um
	 * `wamid` que não corresponde a linha nenhuma e a entrega se perde.
	 */
	await db.schema.alterTable("messages").addColumn("provider_id", "text").execute();

	await sql`
		create unique index messages_provider_id on messages (provider_id)
		where provider_id is not null
	`.execute(db);

	/**
	 * A saída da cliente, com a prova de quando e por onde.
	 *
	 * `clients.opted_out_at` já existe desde a Task 5 e continua sendo a verdade
	 * usada pelo guarda-corpo. Esta tabela é o registro do pedido — a mensagem
	 * exata que a pessoa mandou, para uma reclamação futura ter resposta.
	 */
	await db.schema
		.createTable("optout_requests")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id"))
		.addColumn("channel", "text", (c) => c.notNull())
		.addColumn("phone_e164", "text", (c) => c.notNull())
		/**
		 * O id do número do lado do provedor (`phone_number_id`, na Meta). É o que
		 * vem no webhook, e é por ele que `external_refs` acha a clínica.
		 */
		.addColumn("provider_id", "text")
		/** O texto que a cliente mandou. É a prova do pedido. */
		.addColumn("body", "text", (c) => c.notNull())
		.addColumn("at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await db.schema
		.createIndex("optout_requests_cliente")
		.on("optout_requests")
		.column("client_id")
		.execute();

	/**
	 * `opted_out_at` nunca volta a ser nulo.
	 *
	 * A regra existia só em código. Aqui vira gatilho: quem pediu para sair,
	 * saiu, e nenhuma tela, script ou importação desfaz isso. Reativar exige
	 * `ALTER TABLE ... DISABLE TRIGGER`, que é uma coisa que ninguém faz por
	 * engano.
	 */
	await sql`
		create or replace function clients_optout_nao_volta() returns trigger as $$
		begin
			if old.opted_out_at is not null and new.opted_out_at is null then
				raise exception
					'opted_out_at não volta a ser nulo: quem pediu para sair, saiu.';
			end if;
			return new;
		end;
		$$ language plpgsql
	`.execute(db);

	await sql`
		create trigger clients_optout_permanente
		before update on clients
		for each row execute function clients_optout_nao_volta()
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`drop trigger if exists clients_optout_permanente on clients`.execute(db);
	await sql`drop function if exists clients_optout_nao_volta()`.execute(db);
	await db.schema.dropTable("optout_requests").ifExists().execute();
	await sql`drop index if exists messages_provider_id`.execute(db);
	await db.schema.alterTable("messages").dropColumn("provider_id").execute();
	await sql`drop trigger if exists risk_texts_imutavel on risk_texts`.execute(db);
	await db.schema.dropTable("risk_texts").ifExists().execute();
	await sql`drop function if exists risk_texts_somente_insercao()`.execute(db);
	await db.schema.dropTable("channels").ifExists().execute();
}
