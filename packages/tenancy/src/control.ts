import type { ControlDatabase } from "@pelevia/db";
import { controlMigrator } from "@pelevia/db";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

/**
 * A conexão com o banco de controle.
 *
 * Mora aqui, e não em `@pelevia/db`, porque a regra 1 diz que quem abre conexão
 * é `packages/tenancy`. O `@pelevia/db` descreve o schema; este arquivo é o
 * único caminho até ele.
 */

let pool: Pool | null = null;
let db: Kysely<ControlDatabase> | null = null;

function urlDoControle(): string {
	const url = process.env.CONTROL_DATABASE_URL;
	if (!url) {
		throw new Error(
			"CONTROL_DATABASE_URL não está definida. O catálogo não tem palpite: sem ele, " +
				"não dá para saber em que shard uma clínica mora, e adivinhar é pior do que falhar.",
		);
	}
	return url;
}

export function controlDb(): Kysely<ControlDatabase> {
	if (db) return db;
	pool = new Pool({ connectionString: urlDoControle(), max: 10 });
	db = new Kysely<ControlDatabase>({ dialect: new PostgresDialect({ pool }) });
	return db;
}

/** Fecha o pool. Só para teste e para o encerramento de um processo CLI. */
export async function closeControlDb(): Promise<void> {
	await db?.destroy();
	db = null;
	pool = null;
}

export interface ResultadoMigracao {
	aplicadas: string[];
	erro?: Error;
}

/**
 * Leva o banco de controle até a última versão.
 *
 * Devolve o que aplicou em vez de logar: quem chama decide como reportar, e um
 * runner de CI precisa do resultado, não de texto no stdout.
 */
export async function migrateControlToLatest(
	alvo: Kysely<ControlDatabase> = controlDb(),
): Promise<ResultadoMigracao> {
	const { error, results } = await controlMigrator(alvo).migrateToLatest();
	const aplicadas = (results ?? [])
		.filter((r) => r.status === "Success")
		.map((r) => r.migrationName);

	return error ? { aplicadas, erro: error as Error } : { aplicadas };
}
