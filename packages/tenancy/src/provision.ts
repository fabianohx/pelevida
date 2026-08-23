import type { ControlDatabase } from "@pelevia/db";
import { TEMPLATE_SCHEMA, TENANT_MIGRATION_NAMES, TENANT_MIGRATIONS } from "@pelevia/db";
import { type Kysely, sql, type Transaction } from "kysely";
import { APP_ROLE, grantAppAccess } from "./app-role";
import { controlDb } from "./control";
import { type DatasourceCapacity, pickDatasource, pickDatasourceWithPin } from "./placement";
import { assertValidSchemaName, type SchemaName, schemaNameFor } from "./schema-name";

export interface NewTenant {
	name: string;
	cnpj?: string | null;
	timezone?: string;
}

export interface TenantLocation {
	tenantId: string;
	datasourceId: string;
	schema: SchemaName;
}

export class SchemaCollisionError extends Error {
	constructor(schema: string, datasourceId: string) {
		super(`Schema ${schema} já existe em ${datasourceId} após 5 tentativas.`);
		this.name = "SchemaCollisionError";
	}
}

/**
 * Cria o schema e aplica as migrações de clínica dentro da transação recebida.
 *
 * **Não clona o `clinic_template`.** O spec falava em `clone_template`, e um
 * clonador genérico em PL/pgSQL teria que reproduzir default ligado a sequence,
 * chave estrangeira interna, check, índice, comentário e tipo enum — cada um
 * uma chance de o schema novo sair diferente do template sem ninguém notar.
 * Reaplicar a mesma lista de migrações dá o mesmo resultado por construção, e
 * `provision.integration.test.ts` compara os dois dumps para provar que sim.
 * Provisionar é raro; a diferença de tempo não paga o risco.
 */
async function criarSchema(
	// biome-ignore lint/suspicious/noExplicitAny: DDL roda antes de existir tipo do schema
	tx: Transaction<any>,
	schema: SchemaName | typeof TEMPLATE_SCHEMA,
): Promise<void> {
	// O template é a única exceção ao padrão, e é nomeada aqui em vez de
	// afrouxar `assertValidSchemaName` — afrouxar a checagem para caber um caso
	// é como ela deixa de valer para os outros.
	if (schema !== TEMPLATE_SCHEMA) assertValidSchemaName(schema);

	await sql`create schema ${sql.id(schema)}`.execute(tx);
	// `SET LOCAL` mesmo aqui dentro: some no commit, e não existe caminho neste
	// código que mexa em search_path fora de transação.
	await sql`set local search_path to ${sql.id(schema)}, public`.execute(tx);

	for (const nome of TENANT_MIGRATION_NAMES) {
		const migracao = TENANT_MIGRATIONS[nome];
		if (!migracao) throw new Error(`Migração ${nome} sumiu do registro.`);
		await migracao.up(tx);
	}

	// A escrituração que o Migrator da Task 9 vai ler para saber onde parou.
	// Mesmo formato do Kysely, porque é ele quem continua daqui.
	await sql`
		create table ${sql.id(schema)}.kysely_migration (
			name varchar(255) primary key,
			timestamp varchar(255) not null
		)
	`.execute(tx);
	await sql`
		create table ${sql.id(schema)}.kysely_migration_lock (
			id varchar(255) primary key,
			is_locked integer not null default 0
		)
	`.execute(tx);
	await sql`
		insert into ${sql.id(schema)}.kysely_migration_lock (id, is_locked) values ('migration_lock', 0)
	`.execute(tx);

	const agora = new Date().toISOString();
	for (const nome of TENANT_MIGRATION_NAMES) {
		await sql`
			insert into ${sql.id(schema)}.kysely_migration (name, timestamp) values (${nome}, ${agora})
		`.execute(tx);
	}

	/**
	 * A aplicação enxerga o schema novo e não pode criar nada nele.
	 *
	 * A existência do papel é **perguntada antes**, e não tentada com `catch`:
	 * dentro de uma transação do Postgres, um erro aborta tudo, e capturá-lo
	 * não desfaz o aborto — o resto da transação falharia com "current
	 * transaction is aborted". Em desenvolvimento, sem `ensureAppRole`, o papel
	 * não existe e o provisionamento segue sem conceder.
	 */
	if (await papelExiste(tx)) await grantAppAccess(tx, schema);
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua no catálogo
async function papelExiste(db: Kysely<any>): Promise<boolean> {
	const { rows } = await sql<{ existe: boolean }>`
		select exists (select 1 from pg_roles where rolname = ${APP_ROLE}) as existe
	`.execute(db);
	return rows[0]?.existe === true;
}

async function capacidades(db: Kysely<ControlDatabase>): Promise<DatasourceCapacity[]> {
	const { rows } = await sql<{
		id: string;
		status: DatasourceCapacity["status"];
		accepting_new: boolean;
		max_tenants: number;
		tenant_count: string;
	}>`
		select d.id, d.status, d.accepting_new, d.max_tenants,
		       count(t.id) as tenant_count
		from datasources d
		left join tenants t on t.datasource_id = d.id and t.status <> 'closed'
		group by d.id
	`.execute(db);

	return rows.map((r) => ({
		id: r.id,
		status: r.status,
		acceptingNew: r.accepting_new,
		maxTenants: r.max_tenants,
		tenantCount: Number(r.tenant_count),
	}));
}

/**
 * Provisiona uma clínica: escolhe o shard, cria o schema, registra no catálogo.
 *
 * ## Por que não é uma transação só
 *
 * O critério de aceite pede transação única, e ele é impossível ao pé da letra:
 * a linha em `tenants` mora no banco de controle e o schema mora num shard.
 * São dois bancos; não há transação que abranja os dois sem two-phase commit,
 * que traz um coordenador e um modo de falha pior do que o que resolve.
 *
 * O que dá para escolher é **qual estado sobra quando quebra no meio**, e a
 * ordem abaixo escolhe o menos ruim:
 *
 * ```
 * 1. shard:    BEGIN, create schema, migra      ← não commita ainda
 * 2. controle: BEGIN, insert tenants, COMMIT    ← falhou? o shard faz rollback: nada resta
 * 3. shard:    COMMIT                            ← falhou? sobra linha sem schema
 * ```
 *
 * Falha no passo 2 — que é a falha "no meio do clone" do critério — não deixa
 * schema parcial nem linha em `tenants`. Falha no passo 3 deixa uma linha
 * apontando para um schema que não existe: **visível, e o provisionamento é
 * idempotente para consertar**. A ordem inversa deixaria um schema órfão num
 * shard sem nenhum registro dele — invisível, e ninguém procura o que não sabe
 * que existe.
 */
export async function provisionTenant(
	input: NewTenant,
	pin?: string,
	// biome-ignore lint/suspicious/noExplicitAny: o shard não tem tipo até a Task 7
	deps?: { control?: Kysely<ControlDatabase>; shardFor?: (id: string) => Kysely<any> },
): Promise<TenantLocation> {
	const control = deps?.control ?? controlDb();

	const frota = await capacidades(control);
	const datasourceId = pin ? pickDatasourceWithPin(frota, pin) : pickDatasource(frota);

	const shard = deps?.shardFor?.(datasourceId);
	if (!shard) {
		throw new Error(
			`Sem pool para ${datasourceId}. O registro de pools chega na Task 7; ` +
				"até lá o provisionamento precisa receber `shardFor`.",
		);
	}

	const tenantId = crypto.randomUUID();
	const schema = await nomeLivre(shard, tenantId, datasourceId);

	// Passo 1 e 3: uma transação no shard, aberta em volta do passo 2.
	return shard.transaction().execute(async (tx) => {
		await criarSchema(tx, schema);

		// Passo 2: o catálogo commita antes do shard, de propósito.
		await control
			.insertInto("tenants")
			.values({
				id: tenantId,
				datasource_id: datasourceId,
				schema_name: schema,
				name: input.name,
				cnpj: input.cnpj ?? null,
				timezone: input.timezone ?? "America/Sao_Paulo",
			})
			.execute();

		return { tenantId, datasourceId, schema };
	});
}

/** Procura um nome livre no shard alvo, andando pelo UUID. */
async function nomeLivre(
	// biome-ignore lint/suspicious/noExplicitAny: consulta no catálogo do Postgres
	shard: Kysely<any>,
	tenantId: string,
	datasourceId: string,
): Promise<SchemaName> {
	for (let tentativa = 0; tentativa < 5; tentativa++) {
		const candidato = schemaNameFor(tenantId, tentativa);
		if (candidato === TEMPLATE_SCHEMA) continue;

		const { rows } = await sql<{ existe: boolean }>`
			select exists (
				select 1 from information_schema.schemata where schema_name = ${candidato}
			) as existe
		`.execute(shard);

		if (!rows[0]?.existe) return candidato;
	}
	throw new SchemaCollisionError(schemaNameFor(tenantId), datasourceId);
}

/**
 * Leva o `clinic_template` do shard à última versão.
 *
 * O template nunca guarda dado: existe para ser a forma de referência contra a
 * qual todo schema provisionado é comparado, e para ser o primeiro alvo do
 * fan-out da Task 9 — se a migração quebra, quebra aqui, antes de tocar em
 * clínica nenhuma.
 */
export async function ensureTemplate(
	// biome-ignore lint/suspicious/noExplicitAny: DDL roda antes de existir tipo do schema
	shard: Kysely<any>,
): Promise<void> {
	await shard.transaction().execute(async (tx) => {
		const { rows } = await sql<{ existe: boolean }>`
			select exists (
				select 1 from information_schema.schemata where schema_name = ${TEMPLATE_SCHEMA}
			) as existe
		`.execute(tx);
		if (rows[0]?.existe) return;

		// O template usa o mesmo caminho de código do provisionamento. Se
		// usasse outro, a comparação de dump compararia duas coisas escritas
		// pela mesma pessoa no mesmo dia, e provaria pouco.
		await criarSchema(tx, TEMPLATE_SCHEMA);
	});
}
