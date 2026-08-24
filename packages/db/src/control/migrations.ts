import type { Kysely } from "kysely";
// O Kysely 0.29 moveu o migrator para um subcaminho próprio.
import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import * as m0001 from "../../migrations/control/0001_baseline";
import * as m0002 from "../../migrations/control/0002_preferences";
import * as m0003 from "../../migrations/control/0003_varredura";
import * as m0004 from "../../migrations/control/0004_praca";
import * as m0005 from "../../migrations/control/0005_motor_ia";
import * as m0006 from "../../migrations/control/0006_motor_openai";

/**
 * As migrações do banco de controle, em ordem, listadas à mão.
 *
 * O `FileMigrationProvider` do Kysely varre o disco e importa por caminho. Isso
 * some quando o pacote é consumido como TypeScript puro, e a ordem passa a
 * depender de como o sistema de arquivos ordena nomes. Uma linha por migração
 * é mais barato do que descobrir isso em produção.
 */
const CONTROL_MIGRATIONS: Record<string, Migration> = {
	"0001_baseline": m0001,
	"0002_preferences": m0002,
	"0003_varredura": m0003,
	"0004_praca": m0004,
	"0005_motor_ia": m0005,
	"0006_motor_openai": m0006,
};

const provider: MigrationProvider = {
	getMigrations: async () => CONTROL_MIGRATIONS,
};

/** A última versão que este build conhece. Usada pelo runner e pelos testes. */
export const LATEST_CONTROL_VERSION = Object.keys(CONTROL_MIGRATIONS).sort().at(-1) ?? null;

// biome-ignore lint/suspicious/noExplicitAny: o migrator roda contra qualquer estado do schema
export function controlMigrator(db: Kysely<any>): Migrator {
	return new Migrator({ db, provider });
}

/**
 * Este módulo não abre conexão de propósito. Quem abre é `@pelevia/tenancy`;
 * aqui só mora o que o schema é.
 */
