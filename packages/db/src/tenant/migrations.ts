import type { Kysely } from "kysely";
import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import * as m0001 from "../../migrations/tenant/0001_registry";
import * as m0002 from "../../migrations/tenant/0002_audit_log";
import * as m0003 from "../../migrations/tenant/0003_lgpd";
import * as m0004 from "../../migrations/tenant/0004_corpus";
import * as m0005 from "../../migrations/tenant/0005_agents";
import * as m0006 from "../../migrations/tenant/0006_agenda";
import * as m0007 from "../../migrations/tenant/0007_waitlist";
import * as m0008 from "../../migrations/tenant/0008_clinical";
import * as m0009 from "../../migrations/tenant/0009_commerce";
import * as m0010 from "../../migrations/tenant/0010_packages";
import * as m0011 from "../../migrations/tenant/0011_memberships";
import * as m0012 from "../../migrations/tenant/0012_inventory";
import * as m0013 from "../../migrations/tenant/0013_bundles";
import * as m0014 from "../../migrations/tenant/0014_finance";
import * as m0015 from "../../migrations/tenant/0015_nfse";
import * as m0016 from "../../migrations/tenant/0016_documents";
import * as m0017 from "../../migrations/tenant/0017_engine";
import * as m0018 from "../../migrations/tenant/0018_channels";
import * as m0019 from "../../migrations/tenant/0019_painel";
import * as m0020 from "../../migrations/tenant/0020_embedding_model";
import * as m0021 from "../../migrations/tenant/0021_client_fields";
import * as m0022 from "../../migrations/tenant/0022_origem_externa";
import * as m0023 from "../../migrations/tenant/0023_piloto";
import * as m0024 from "../../migrations/tenant/0024_relatorio_da_noite";
import * as m0025 from "../../migrations/tenant/0025_consentimento";
import * as m0026 from "../../migrations/tenant/0026_janela_de_envio";
import * as m0027 from "../../migrations/tenant/0027_fila_tem_partida";
import * as m0028 from "../../migrations/tenant/0028_pareamento_do_qr";
import * as m0029 from "../../migrations/tenant/0029_atendimento";
import * as m0030 from "../../migrations/tenant/0030_conversa";
import * as m0031 from "../../migrations/tenant/0031_motor_do_agente";
import * as m0032 from "../../migrations/tenant/0032_estilo";
import * as m0033 from "../../migrations/tenant/0033_ensaio_com_cliente";
import * as m0034 from "../../migrations/tenant/0034_memoria_longa";
import * as m0035 from "../../migrations/tenant/0035_faq";
import * as m0036 from "../../migrations/tenant/0036_frota";

/**
 * As migrações aplicadas ao `clinic_template` e a cada schema de clínica.
 *
 * Listadas à mão, pelo mesmo motivo das de controle: varredura de disco some
 * quando o pacote é consumido como TypeScript, e a ordem passa a depender do
 * sistema de arquivos.
 */
export const TENANT_MIGRATIONS: Record<string, Migration> = {
	"0001_registry": m0001,
	"0002_audit_log": m0002,
	"0003_lgpd": m0003,
	"0004_corpus": m0004,
	"0005_agents": m0005,
	"0006_agenda": m0006,
	"0007_waitlist": m0007,
	"0008_clinical": m0008,
	"0009_commerce": m0009,
	"0010_packages": m0010,
	"0011_memberships": m0011,
	"0012_inventory": m0012,
	"0013_bundles": m0013,
	"0014_finance": m0014,
	"0015_nfse": m0015,
	"0016_documents": m0016,
	"0017_engine": m0017,
	"0018_channels": m0018,
	"0019_painel": m0019,
	"0020_embedding_model": m0020,
	"0021_client_fields": m0021,
	"0022_origem_externa": m0022,
	"0023_piloto": m0023,
	"0024_relatorio_da_noite": m0024,
	"0025_consentimento": m0025,
	"0026_janela_de_envio": m0026,
	"0027_fila_tem_partida": m0027,
	"0028_pareamento_do_qr": m0028,
	"0029_atendimento": m0029,
	"0030_conversa": m0030,
	"0031_motor_do_agente": m0031,
	"0032_estilo": m0032,
	"0033_ensaio_com_cliente": m0033,
	"0034_memoria_longa": m0034,
	"0035_faq": m0035,
	"0036_frota": m0036,
};

/** Em ordem. O provisionamento aplica exatamente esta sequência. */
export const TENANT_MIGRATION_NAMES: readonly string[] = Object.keys(TENANT_MIGRATIONS).sort();

const provider: MigrationProvider = {
	getMigrations: async () => TENANT_MIGRATIONS,
};

/**
 * Migrator apontado para um schema específico.
 *
 * A escrituração vive **dentro** do schema da clínica, não num
 * `public.schema_migrations` do shard. O spec descrevia o registro por shard,
 * mas isso só fecharia se todas as clínicas estivessem sempre na mesma versão
 * — e o fan-out da Task 9 é retomável em lotes, então no meio de uma migração
 * elas não estão. A verdade tem que ser por schema.
 */
// biome-ignore lint/suspicious/noExplicitAny: o migrator roda contra qualquer estado do schema
export function tenantMigrator(db: Kysely<any>, schema: string): Migrator {
	return new Migrator({
		db,
		provider,
		migrationTableSchema: schema,
	});
}

/** O schema canônico. Nunca guarda dado; existe para ser a forma de referência. */
export const TEMPLATE_SCHEMA = "clinic_template";
