import { type Kysely, sql } from "kysely";

/**
 * Campos personalizados da cliente: a definição e os valores.
 *
 * O cadastro nasceu com sete colunas fixas, e sete colunas não descrevem uma
 * clínica: tipo de pele, alergia, como conheceu, quem indicou. Cada clínica
 * quer as suas, e a alternativa a isto é a coluna `observacao` de texto livre —
 * confortável de escrever, inútil de consultar.
 *
 * ## Duas tabelas, e não um `jsonb` na cliente
 *
 * A primeira versão guardava os valores num `jsonb` em `clients`. Funcionava e
 * era pior por três motivos que só aparecem depois:
 *
 * - **A chave virava o identificador de armazenamento.** Renomear o campo
 *   órfãva todo valor gravado, então renomear tinha que ser proibido — uma
 *   restrição que existia por causa do formato, não por causa do domínio.
 * - **Número guardado em `jsonb` não tem tipo do banco.** "10" ordena antes de
 *   "9", e a comparação `> 3` não existe.
 * - **Não havia integridade.** Uma chave escrita errado ficava lá para sempre,
 *   e nada no banco sabia que ela não correspondia a campo nenhum.
 *
 * Com `client_field_values` a referência é por `field_id`. Renomear passa a ser
 * livre, o tipo é do Postgres, e a chave textual deixa de existir — o rótulo é
 * o nome, e nome se muda.
 *
 * ## Uma coluna por tipo
 *
 * `value_text`, `value_number`, `value_date`, exatamente uma preenchida. O
 * `check` garante a exclusividade e um gatilho garante que a preenchida é a que
 * o tipo do campo pede. Uma coluna `text` só, com conversão na leitura, era
 * mais curta e devolvia a ordenação lexical de volta.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("client_field_defs")
		.addColumn("id", "uuid", (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()`))
		/** O nome, e o identificador é o `id`. Renomear não mexe em valor nenhum. */
		.addColumn("label", "text", (c) => c.notNull())
		.addColumn("type", "text", (c) => c.notNull())
		/** Só para `escolha`: as opções, em ordem. Nulo nos outros tipos. */
		.addColumn("options", "jsonb")
		.addColumn("required", "boolean", (c) => c.notNull().defaultTo(false))
		/**
		 * Campo que só quem tem `clinical.read` enxerga.
		 *
		 * Sem isto, uma clínica que cria "alergias" acabou de pôr dado clínico
		 * numa tabela que a recepção lê inteira — e a separação que o prontuário
		 * mantém com uma permissão própria vira decorativa.
		 */
		.addColumn("clinical", "boolean", (c) => c.notNull().defaultTo(false))
		/**
		 * O campo pode ser lido pelos agentes ao escrever uma mensagem.
		 *
		 * **Padrão falso, e é a escolha que importa.** Lista branca: um campo
		 * novo não chega ao modelo por omissão, e quem decide que ele deve chegar
		 * é a clínica, campo por campo. Lista negra — "tudo menos o que
		 * marcarem" — deixa passar o campo em que ninguém pensou, e o campo em
		 * que ninguém pensou é sempre o do print da reclamação.
		 */
		.addColumn("agent_visible", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("position", "integer", (c) => c.notNull().defaultTo(0))
		.addColumn("archived_at", "timestamptz")
		.addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.execute();

	await sql`
		alter table client_field_defs
			add constraint client_field_defs_tipo_conhecido
				check (type in ('texto', 'numero', 'data', 'escolha')),
			add constraint client_field_defs_rotulo_nao_vazio
				check (length(btrim(label)) between 1 and 40),
			/*
			 * Escolha sem opções é um campo que não aceita nada; opções em campo
			 * de texto é uma lista que ninguém lê. As duas metades da mesma regra.
			 */
			add constraint client_field_defs_opcoes_coerentes
				check (
					(type = 'escolha' and jsonb_typeof(options) = 'array' and jsonb_array_length(options) > 0)
					or (type <> 'escolha' and options is null)
				),
			/*
			 * Dado clínico nunca vai para o modelo, e isto não é uma regra de
			 * aplicação que alguém possa esquecer de conferir. O par proibido é
			 * proibido no banco.
			 */
			add constraint client_field_defs_clinico_nao_vai_ao_modelo
				check (not (clinical and agent_visible))
	`.execute(db);

	/**
	 * Dois campos ativos com o mesmo nome confundem duas vezes: a clínica não
	 * sabe qual preencher, e o modelo recebe a mesma etiqueta duas vezes.
	 *
	 * Só entre os **ativos**. Arquivar e recriar com o mesmo nome é legítimo
	 * agora que os valores antigos ficam presos ao campo antigo pelo `id` — o
	 * problema de ressuscitar valor debaixo de definição nova era do formato
	 * anterior, e morreu com ele.
	 */
	await sql`
		create unique index client_field_defs_rotulo_unico
		on client_field_defs (lower(btrim(label))) where archived_at is null
	`.execute(db);

	await sql`
		create index client_field_defs_ordem
		on client_field_defs (position, label) where archived_at is null
	`.execute(db);

	await db.schema
		.createTable("client_field_values")
		/**
		 * `cascade` nos dois lados, por motivos diferentes. Na cliente é LGPD:
		 * exclusão a pedido da titular tem que levar o que a clínica anotou sobre
		 * ela. No campo é coerência: valor sem definição é ilegível, e o caminho
		 * normal de aposentar um campo é arquivar, não apagar.
		 */
		.addColumn("client_id", "uuid", (c) => c.notNull().references("clients.id").onDelete("cascade"))
		.addColumn("field_id", "uuid", (c) =>
			c.notNull().references("client_field_defs.id").onDelete("cascade"),
		)
		.addColumn("value_text", "text")
		.addColumn("value_number", "numeric(14, 4)")
		.addColumn("value_date", "date")
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addPrimaryKeyConstraint("client_field_values_pk", ["client_id", "field_id"])
		.execute();

	await sql`
		alter table client_field_values
			/*
			 * Uma e só uma. Zero seria "preenchido com nada", que é o mesmo que
			 * não ter linha — e ter as duas formas garante que duas fichas iguais
			 * pareçam diferentes.
			 */
			add constraint client_field_values_um_valor
				check (num_nonnulls(value_text, value_number, value_date) = 1),
			add constraint client_field_values_texto_nao_vazio
				check (value_text is null or length(value_text) between 1 and 200)
	`.execute(db);

	/**
	 * A coluna preenchida é a que o tipo do campo pede.
	 *
	 * O `check` acima garante que só uma está preenchida; ele não pode garantir
	 * **qual**, porque o tipo mora na outra tabela. Sem o gatilho, um número
	 * gravado em `value_text` passaria — e sairia da consulta ordenando
	 * lexicalmente, que é exatamente o defeito que as três colunas existem para
	 * remover.
	 */
	await sql`
		create or replace function client_field_values_coerentes() returns trigger as $$
		declare t text;
		begin
			select type into t from client_field_defs where id = new.field_id;
			if t is null then
				raise exception 'Campo personalizado % não existe.', new.field_id;
			end if;
			if (t = 'numero') <> (new.value_number is not null)
			   or (t = 'data') <> (new.value_date is not null)
			   or (t in ('texto', 'escolha')) <> (new.value_text is not null) then
				raise exception
					'O valor não corresponde ao tipo % do campo personalizado.', t;
			end if;
			return new;
		end;
		$$ language plpgsql
	`.execute(db);

	await sql`
		create trigger client_field_values_tipo_certo
		before insert or update on client_field_values
		for each row execute function client_field_values_coerentes()
	`.execute(db);

	/**
	 * "Quem tem fototipo IV" e "quem já fez mais de três sessões".
	 *
	 * Por campo primeiro, porque toda pergunta começa escolhendo o campo. Dois
	 * índices e não um composto com as três colunas: uma consulta olha uma
	 * coluna só, e um índice sobre as três nunca é usado inteiro.
	 */
	await sql`
		create index client_field_values_texto on client_field_values (field_id, value_text)
		where value_text is not null
	`.execute(db);
	await sql`
		create index client_field_values_numero on client_field_values (field_id, value_number)
		where value_number is not null
	`.execute(db);
	await sql`
		create index client_field_values_data on client_field_values (field_id, value_date)
		where value_date is not null
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await sql`
		drop trigger if exists client_field_values_tipo_certo on client_field_values
	`.execute(db);
	await db.schema.dropTable("client_field_values").ifExists().execute();
	await sql`drop function if exists client_field_values_coerentes()`.execute(db);
	await db.schema.dropTable("client_field_defs").ifExists().execute();
}
