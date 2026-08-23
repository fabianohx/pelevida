import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "./migrations";

/**
 * Roda contra um Postgres 16 de verdade. Sem banco não há teste: uma restrição
 * `check` só existe quando o servidor a rejeita, e afirmar que ela existe lendo
 * o arquivo de migração é afirmar que o arquivo está escrito, não que funciona.
 *
 *   docker compose -f docker-compose.test.yml up -d
 *   pnpm test:integration
 */

const url = process.env.CONTROL_DATABASE_URL;
if (!url) {
	throw new Error(
		"CONTROL_DATABASE_URL não está definida. Suba o Postgres de teste com " +
			"`docker compose -f docker-compose.test.yml up -d` antes de rodar a integração.",
	);
}

// biome-ignore lint/suspicious/noExplicitAny: o teste inspeciona o schema cru
let db: Kysely<any>;
let pool: Pool;

beforeAll(async () => {
	pool = new Pool({ connectionString: url, max: 4 });
	db = new Kysely({ dialect: new PostgresDialect({ pool }) });
	// Estado limpo a cada execução: o teste é sobre o que a migração produz.
	await sql`drop schema public cascade; create schema public`.execute(db);
	const { error } = await controlMigrator(db).migrateToLatest();
	if (error) throw error;
}, 60_000);

afterAll(async () => {
	await db?.destroy();
});

/** Inventário exato do banco de controle. Coluna nova aqui é decisão consciente. */
const ESPERADO: Record<string, string[]> = {
	datasources: [
		"accepting_new",
		"created_at",
		"database",
		"host",
		"id",
		"max_tenants",
		"port",
		"region",
		"secret_ref",
		"status",
	],
	external_refs: ["external_id", "provider", "tenant_id"],
	/**
	 * Catálogo de motor de IA. Configuração de plataforma, não dado de clínica:
	 * a linha diz qual modelo e a que preço de tabela, e nenhuma clínica é
	 * identificável a partir dela. Quem aponta é `tenants.llm_engine_id`.
	 */
	llm_engines: [
		"base_url",
		"created_at",
		"id",
		"kind",
		"model",
		"price_cache_read",
		"price_cache_write",
		"price_in",
		"price_out",
		"secret_ref",
		"status",
	],
	migration_runs: [
		"datasource_id",
		"error",
		"finished_at",
		"schemas_done",
		"schemas_total",
		"started_at",
		"status",
		"version",
	],
	platform_audit: ["id", "metric", "observed_on", "tenant_id", "value"],
	tenants: [
		"city",
		"cnpj",
		"created_at",
		"datasource_id",
		"id",
		"last_swept_at",
		"llm_engine_id",
		"location_version",
		"moving_to",
		"name",
		"schema_name",
		"state",
		"status",
		"timezone",
		"write_frozen_at",
	],
	/**
	 * Layout de tela, não dado de clínica: quais colunas a pessoa escondeu,
	 * quais filtros marcou, por qual coluna ordenou. Mora aqui porque a
	 * preferência é da pessoa, e a mesma pessoa pode atender duas clínicas do
	 * grupo. `value` é `jsonb` e é onde o cuidado precisa estar — nada que
	 * identifique cliente entra nele.
	 */
	user_preferences: ["key", "updated_at", "user_id", "value"],
	user_tenant_access: ["role", "tenant_id", "user_id"],
	users: ["created_at", "email", "id", "name", "password_hash"],
};

/**
 * A única isenção do padrão de "dinheiro", nomeada uma a uma.
 *
 * O padrão existe para impedir **dinheiro de clínica** — venda, pagamento,
 * fatura — de vazar para o banco de controle. Estes quatro são preço de tabela
 * do fornecedor de IA, em dólares por milhão de tokens: são o mesmo número para
 * toda a frota e não identificam clínica nenhuma.
 *
 * Isenção qualificada por tabela de propósito. `tenants.price_qualquer_coisa`
 * continua sendo recusado, que é exatamente o caso que o padrão foi escrito
 * para pegar.
 *
 * O preço mora no banco, e não numa tabela em código, pelo motivo registrado em
 * `packages/adapters/src/anthropic/llm.ts`: preço muda, e tabela desatualizada
 * não quebra nada — só faz o relatório de custo mentir.
 */
const DINHEIRO_DE_PLATAFORMA = new Set([
	"llm_engines.price_in",
	"llm_engines.price_out",
	"llm_engines.price_cache_read",
	"llm_engines.price_cache_write",
]);

async function colunas(): Promise<Record<string, string[]>> {
	const linhas = await sql<{ table_name: string; column_name: string }>`
		select table_name, column_name
		from information_schema.columns
		where table_schema = 'public'
		  and table_name <> 'kysely_migration'
		  and table_name <> 'kysely_migration_lock'
		order by table_name, column_name
	`.execute(db);

	const out: Record<string, string[]> = {};
	for (const l of linhas.rows) {
		const cols = out[l.table_name] ?? [];
		cols.push(l.column_name);
		out[l.table_name] = cols;
	}
	return out;
}

describe("o banco de controle não guarda dado de clínica", () => {
	it("tem exatamente as tabelas e colunas declaradas", async () => {
		// Inventário exato em vez de amostragem: assim uma coluna nova só entra
		// se alguém a escrever aqui também, e essa edição é a revisão.
		expect(await colunas()).toEqual(ESPERADO);
	});

	/**
	 * O inventário sozinho passaria se alguém acrescentasse a coluna nos dois
	 * lugares sem pensar. Este teste dá o motivo, com o nome do padrão que
	 * bateu, para quem estiver lendo a falha às onze da noite.
	 */
	it.each([
		["dado clínico", /diagn|prontuar|anamnese|procedimento|treatment|clinical|prescri/],
		["dado de cliente", /(^|_)(cliente|client|paciente|patient)|nascimento|birth|\bcpf\b/],
		["dinheiro", /valor|amount|price|preco|pagament|payment|invoice|nfse|cartao|card|fatura/],
		["segredo em claro", /password(?!_hash$)|senha|secret(?!_ref$)|token|api_key/],
	])("não tem coluna de %s", async (_rotulo, padrao) => {
		const inventario = await colunas();
		const achados: string[] = [];
		for (const [tabela, cols] of Object.entries(inventario)) {
			for (const col of cols) {
				const qualificada = `${tabela}.${col}`;
				if (padrao.test(col) && !DINHEIRO_DE_PLATAFORMA.has(qualificada)) {
					achados.push(qualificada);
				}
			}
		}
		expect(achados).toEqual([]);
	});

	/**
	 * A exceção tem que continuar sendo exatamente estas quatro.
	 *
	 * Sem este teste, a isenção viraria uma porta: bastaria alguém acrescentar
	 * `price_da_sessao` em `llm_engines` — ou uma coluna de dinheiro em qualquer
	 * tabela cujo nome alguém adicionasse ao conjunto — para dinheiro de clínica
	 * entrar no banco de controle pela brecha aberta aqui.
	 */
	it("a isenção de dinheiro cobre só o preço de tabela do fornecedor", async () => {
		expect([...DINHEIRO_DE_PLATAFORMA].sort()).toEqual([
			"llm_engines.price_cache_read",
			"llm_engines.price_cache_write",
			"llm_engines.price_in",
			"llm_engines.price_out",
		]);
	});

	it("credencial de datasource é referência, não senha", async () => {
		const cols = (await colunas()).datasources ?? [];
		expect(cols).toContain("secret_ref");
		expect(cols.filter((c) => /senha|password|secret$|credential/.test(c))).toEqual([]);
	});

	it("users.password_hash é a exceção deliberada", async () => {
		// Autenticação é global e acontece antes de saber qual clínica é, então
		// o hash mora aqui. É hash, não senha, e é a única coluna do tipo.
		expect((await colunas()).users).toContain("password_hash");
	});
});

describe("tenants.schema_name só aceita a forma canônica", () => {
	beforeAll(async () => {
		await sql`
			insert into datasources (id, host, database, secret_ref)
			values ('shard-test', 'localhost', 'pelevia_control', 'sm://test')
			on conflict (id) do nothing
		`.execute(db);
	});

	const inserir = (schema: string) =>
		sql`
		insert into tenants (datasource_id, schema_name, name)
		values ('shard-test', ${schema}, 'Clínica de Teste')
	`.execute(db);

	it.each([
		["clinic_7f3a9c", "seis hex minúsculos"],
		["clinic_000000", "zeros são hex"],
		["clinic_ffffff", "f é hex"],
	])("aceita %s (%s)", async (schema) => {
		await expect(inserir(schema)).resolves.toBeDefined();
	});

	it.each([
		["public", "schema do sistema"],
		["pg_catalog", "schema do sistema"],
		["", "vazio"],
		["clinic_", "sem sufixo"],
		["clinic_abc12", "cinco caracteres"],
		["clinic_abc1234", "sete caracteres"],
		["clinic_ABC123", "maiúscula não é hex aqui"],
		["clinic_abcdeg", "g não é hex"],
		["Clínica da Ludmilla", "nome de clínica"],
		["clinic_abc123; drop table tenants--", "injeção"],
		["clinic_abc123 ", "espaço à direita"],
		[" clinic_abc123", "espaço à esquerda"],
		["clinic_abc123\nclinic_def456", "quebra de linha"],
	])("rejeita %j (%s)", async (schema) => {
		// A âncora `$` do Postgres casa antes de \n; o teste da quebra de linha
		// existe porque `^…$` sozinho deixaria passar.
		await expect(inserir(schema)).rejects.toThrow();
	});
});

describe("as restrições que sobram", () => {
	it("status de datasource fora da lista é rejeitado", async () => {
		await expect(
			sql`insert into datasources (id, host, database, secret_ref, status)
			    values ('shard-x', 'h', 'd', 'sm://x', 'ligado')`.execute(db),
		).rejects.toThrow();
	});

	it("papel fora da lista é rejeitado", async () => {
		const u = await sql<{ id: string }>`
			insert into users (email, name) values ('a@b.c', 'A') returning id
		`.execute(db);
		const t = await sql<{ id: string }>`select id from tenants limit 1`.execute(db);
		const userId = u.rows[0]?.id;
		const tenantId = t.rows[0]?.id;
		expect(userId).toBeDefined();
		expect(tenantId).toBeDefined();

		await expect(
			sql`insert into user_tenant_access (user_id, tenant_id, role)
			    values (${userId}, ${tenantId}, 'admin')`.execute(db),
		).rejects.toThrow();
	});

	it("e-mail não diferencia maiúscula", async () => {
		await sql`insert into users (email, name) values ('Ludmilla@Clinica.BR', 'L')`.execute(db);
		await expect(
			sql`insert into users (email, name) values ('ludmilla@clinica.br', 'L2')`.execute(db),
		).rejects.toThrow();
	});

	it("a mesma clínica não pode ocupar dois shards com o mesmo schema", async () => {
		await expect(
			sql`insert into tenants (datasource_id, schema_name, name)
			    values ('shard-test', 'clinic_7f3a9c', 'Outra')`.execute(db),
		).rejects.toThrow();
	});
});
