import type { Generated } from "kysely";

/**
 * Tipos do Kysely e migrações. Este pacote descreve o schema; quem abre
 * conexão é `@pelevia/tenancy`, e ninguém mais.
 */

export { controlMigrator, LATEST_CONTROL_VERSION } from "./control/migrations";
export {
	TEMPLATE_SCHEMA,
	TENANT_MIGRATION_NAMES,
	TENANT_MIGRATIONS,
	tenantMigrator,
} from "./tenant/migrations";

/** Banco de controle: onde cada clínica mora e quem pode entrar. */
export interface ControlDatabase {
	datasources: DatasourcesTable;
	llm_engines: LlmEnginesTable;
	tenants: TenantsTable;
	users: UsersTable;
	user_tenant_access: UserTenantAccessTable;
	external_refs: ExternalRefsTable;
	migration_runs: MigrationRunsTable;
	platform_audit: PlatformAuditTable;
}

export type DatasourceStatus = "active" | "draining" | "readonly" | "offline";
export type LlmEngineKind = "anthropic" | "openai";
export type LlmEngineStatus = "active" | "retired";
export type TenantStatus = "active" | "suspended" | "migrating" | "closed";
export type TenantRole = "owner" | "manager" | "receptionist" | "professional";
export type MigrationRunStatus = "pending" | "running" | "done" | "failed";

interface DatasourcesTable {
	id: string;
	host: string;
	port: Generated<number>;
	database: string;
	/** Chave no gerenciador de segredo. Nunca a senha. */
	secret_ref: string;
	region: string | null;
	status: Generated<DatasourceStatus>;
	accepting_new: Generated<boolean>;
	max_tenants: Generated<number>;
	created_at: Generated<Date>;
}

/**
 * Um motor de IA que a plataforma oferece. Catálogo, como `datasources`.
 *
 * Os quatro preços são `numeric` no banco e chegam como **string** aqui: o
 * driver do Postgres não converte `numeric` para `number`, porque nem todo
 * `numeric` cabe num double. Quem lê converte, e o teste do repositório prova
 * que converteu.
 */
interface LlmEnginesTable {
	id: string;
	kind: LlmEngineKind;
	/** Nulo usa o endereço padrão do SDK. */
	base_url: string | null;
	model: string;
	/** Chave no gerenciador de segredo. Nunca a chave. */
	secret_ref: string;
	price_in: string;
	price_out: string;
	price_cache_read: string;
	price_cache_write: string;
	status: Generated<LlmEngineStatus>;
	created_at: Generated<Date>;
}

interface TenantsTable {
	id: Generated<string>;
	datasource_id: string;
	/** Nulo é o caminho normal: quer dizer "o motor padrão da plataforma". */
	llm_engine_id: string | null;
	/** Sempre `clinic_` + 6 hex. Restrição no banco e em `assertValidSchemaName`. */
	schema_name: string;
	name: string;
	cnpj: string | null;
	/** Praça da clínica. Nulo é o estado final de quem não preencheu. */
	city: string | null;
	state: string | null;
	timezone: Generated<string>;
	status: Generated<TenantStatus>;
	moving_to: string | null;
	write_frozen_at: Date | null;
	location_version: Generated<number>;
	created_at: Generated<Date>;
}

interface UsersTable {
	id: Generated<string>;
	email: string;
	password_hash: string | null;
	name: string;
	created_at: Generated<Date>;
}

interface UserTenantAccessTable {
	user_id: string;
	tenant_id: string;
	role: TenantRole;
}

interface ExternalRefsTable {
	provider: string;
	external_id: string;
	tenant_id: string;
}

interface MigrationRunsTable {
	version: string;
	datasource_id: string;
	status: MigrationRunStatus;
	schemas_total: number | null;
	schemas_done: Generated<number>;
	started_at: Date | null;
	finished_at: Date | null;
	error: string | null;
}

interface PlatformAuditTable {
	id: Generated<number>;
	tenant_id: string;
	observed_on: string;
	metric: string;
	value: string;
}

/** Schema de uma clínica. Task 6. */
// biome-ignore lint/suspicious/noEmptyInterface: preenchido na Task 6
export interface TenantDatabase {}
