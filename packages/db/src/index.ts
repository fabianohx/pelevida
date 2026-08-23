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
	tenants: TenantsTable;
	users: UsersTable;
	user_tenant_access: UserTenantAccessTable;
	external_refs: ExternalRefsTable;
	migration_runs: MigrationRunsTable;
	platform_audit: PlatformAuditTable;
}

export type DatasourceStatus = "active" | "draining" | "readonly" | "offline";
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

interface TenantsTable {
	id: Generated<string>;
	datasource_id: string;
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
