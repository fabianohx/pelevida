import type { ControlDatabase } from "@pelevia/db";
import { TEMPLATE_SCHEMA, TENANT_MIGRATION_NAMES, TENANT_MIGRATIONS } from "@pelevia/db";
import { type Kysely, sql } from "kysely";
import { controlDb } from "./control";
import { assertValidSchemaName } from "./schema-name";

/**
 * Fan-out de migração pela frota.
 *
 * Por datasource: o `clinic_template` primeiro, depois as clínicas em lotes.
 * Retomável, porque um fan-out sobre centenas de schemas vai ser interrompido
 * mais cedo ou mais tarde — deploy, rede, alguém apertando Ctrl-C.
 *
 * A retomada é exata **sem contador**: o que decide se um schema precisa de
 * trabalho é a tabela `kysely_migration` dentro dele. `migration_runs` conta
 * progresso para quem está olhando; ele não é a fonte da verdade, e é por isso
 * que matar o runner no meio não estraga nada.
 */

export class MigrationGapError extends Error {
	constructor(readonly atrasados: Array<{ schema: string; atras: number }>) {
		super(
			`${atrasados.length} schema(s) mais de uma versão atrás do alvo: ` +
				`${atrasados
					.slice(0, 5)
					.map((a) => `${a.schema} (-${a.atras})`)
					.join(", ")}. ` +
				"Migração é online-safe em três releases — adiciona, preenche, restringe. " +
				"Pular duas de uma vez salta a janela de preenchimento.",
		);
		this.name = "MigrationGapError";
	}
}

export class TemplateMigrationError extends Error {
	constructor(
		readonly datasourceId: string,
		readonly causa: unknown,
	) {
		super(
			`Template de ${datasourceId} falhou: ${String(causa)}. ` +
				"Nenhum schema de clínica foi tocado neste shard.",
		);
		this.name = "TemplateMigrationError";
	}
}

export interface MigrationReport {
	version: string;
	porDatasource: Array<{
		datasourceId: string;
		status: "done" | "failed" | "skipped";
		schemasTotal: number;
		schemasDone: number;
		jaEmDia: number;
		erro?: string;
	}>;
}

export interface MigrateDeps {
	control?: Kysely<ControlDatabase>;
	// biome-ignore lint/suspicious/noExplicitAny: o shard só ganha tipo na Task 11
	shardFor: (datasourceId: string) => Kysely<any> | Promise<Kysely<any>>;
	onProgress?: (datasourceId: string, feitos: number, total: number) => void;
}

/** Migrações já aplicadas num schema, em ordem. */
async function aplicadas(
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	shard: Kysely<any>,
	schema: string,
): Promise<string[]> {
	const { rows } = await sql<{ name: string }>`
		select name from ${sql.id(schema)}.kysely_migration order by name
	`.execute(shard);
	return rows.map((r) => r.name);
}

/** Índice da última migração aplicada, ou -1 se nenhuma. */
function indiceAtual(nomes: string[]): number {
	let i = -1;
	for (const n of nomes) {
		const idx = TENANT_MIGRATION_NAMES.indexOf(n);
		if (idx > i) i = idx;
	}
	return i;
}

/** Os schemas de clínica que existem neste shard. */
async function schemasDeClinica(
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	shard: Kysely<any>,
): Promise<string[]> {
	const { rows } = await sql<{ nspname: string }>`
		select nspname from pg_namespace
		where nspname ~ '^clinic_[0-9a-f]{6}$'
		order by nspname
	`.execute(shard);
	return rows.map((r) => r.nspname);
}

/**
 * Leva um schema até o alvo, uma migração por transação.
 *
 * Uma transação por migração, e não uma por schema: se a terceira de cinco
 * falhar, as duas primeiras ficam aplicadas e registradas, e a retomada começa
 * exatamente dali. Envolver as cinco numa transação só faria o schema voltar ao
 * zero a cada tropeço, e num fan-out de centenas isso nunca converge.
 */
async function migrarSchema(
	// biome-ignore lint/suspicious/noExplicitAny: DDL
	shard: Kysely<any>,
	schema: string,
	alvoIdx: number,
): Promise<number> {
	if (schema !== TEMPLATE_SCHEMA) assertValidSchemaName(schema);

	const feitas = await aplicadas(shard, schema);
	let atual = indiceAtual(feitas);
	let contador = 0;

	while (atual < alvoIdx) {
		const proxima = TENANT_MIGRATION_NAMES[atual + 1];
		if (!proxima) break;
		const migracao = TENANT_MIGRATIONS[proxima];
		if (!migracao) throw new Error(`Migração ${proxima} sumiu do registro.`);

		await shard.transaction().execute(async (tx) => {
			await sql`set local search_path to ${sql.id(schema)}, public`.execute(tx);
			await migracao.up(tx);
			await sql`
				insert into ${sql.id(schema)}.kysely_migration (name, timestamp)
				values (${proxima}, ${new Date().toISOString()})
			`.execute(tx);
		});

		atual += 1;
		contador += 1;
	}
	return contador;
}

/**
 * Espalha as migrações por toda a frota.
 *
 * @param version alvo; omitido, usa a última que este build conhece
 */
export async function migrateAll(
	deps: MigrateDeps,
	opts: { version?: string; datasourceIds?: string[]; batchSize?: number } = {},
): Promise<MigrationReport> {
	const control = deps.control ?? controlDb();
	const version = opts.version ?? TENANT_MIGRATION_NAMES.at(-1);
	if (!version) throw new Error("Não há migração de clínica registrada.");

	const alvoIdx = TENANT_MIGRATION_NAMES.indexOf(version);
	if (alvoIdx < 0) throw new Error(`Versão ${version} não existe no registro.`);

	const lote = opts.batchSize ?? 25;

	const datasources = await control
		.selectFrom("datasources")
		.select("id")
		.$if(!!opts.datasourceIds?.length, (q) => q.where("id", "in", opts.datasourceIds ?? []))
		.where("status", "!=", "offline")
		.orderBy("id")
		.execute();

	const relatorio: MigrationReport = { version, porDatasource: [] };

	for (const { id: datasourceId } of datasources) {
		const shard = await deps.shardFor(datasourceId);

		await control
			.insertInto("migration_runs")
			.values({ version, datasource_id: datasourceId, status: "running", started_at: new Date() })
			.onConflict((oc) =>
				oc.columns(["version", "datasource_id"]).doUpdateSet({
					status: "running",
					started_at: new Date(),
					error: null,
				}),
			)
			.execute();

		try {
			const clinicas = await schemasDeClinica(shard);

			/**
			 * Pré-checagem antes de tocar em qualquer coisa. Recusar depois de
			 * migrar metade da frota seria pior do que não recusar.
			 */
			const atrasados: Array<{ schema: string; atras: number }> = [];
			for (const schema of [TEMPLATE_SCHEMA, ...clinicas]) {
				const atras = alvoIdx - indiceAtual(await aplicadas(shard, schema));
				if (atras > 1) atrasados.push({ schema, atras });
			}
			if (atrasados.length) throw new MigrationGapError(atrasados);

			// O template primeiro. Se ele quebra, o shard para aqui, e nenhuma
			// clínica chega a ser tocada — é para isso que o template existe.
			try {
				await migrarSchema(shard, TEMPLATE_SCHEMA, alvoIdx);
			} catch (causa) {
				throw new TemplateMigrationError(datasourceId, causa);
			}

			await control
				.updateTable("migration_runs")
				.set({ schemas_total: clinicas.length, schemas_done: 0 })
				.where("version", "=", version)
				.where("datasource_id", "=", datasourceId)
				.execute();

			let feitos = 0;
			let jaEmDia = 0;

			for (let i = 0; i < clinicas.length; i += lote) {
				const bloco = clinicas.slice(i, i + lote);
				for (const schema of bloco) {
					const n = await migrarSchema(shard, schema, alvoIdx);
					if (n === 0) jaEmDia += 1;
					feitos += 1;
				}
				await control
					.updateTable("migration_runs")
					.set({ schemas_done: feitos })
					.where("version", "=", version)
					.where("datasource_id", "=", datasourceId)
					.execute();
				deps.onProgress?.(datasourceId, feitos, clinicas.length);
			}

			await control
				.updateTable("migration_runs")
				.set({ status: "done", finished_at: new Date(), schemas_done: feitos })
				.where("version", "=", version)
				.where("datasource_id", "=", datasourceId)
				.execute();

			relatorio.porDatasource.push({
				datasourceId,
				status: "done",
				schemasTotal: clinicas.length,
				schemasDone: feitos,
				jaEmDia,
			});
		} catch (causa) {
			await control
				.updateTable("migration_runs")
				.set({ status: "failed", finished_at: new Date(), error: String(causa) })
				.where("version", "=", version)
				.where("datasource_id", "=", datasourceId)
				.execute();

			relatorio.porDatasource.push({
				datasourceId,
				status: "failed",
				schemasTotal: 0,
				schemasDone: 0,
				jaEmDia: 0,
				erro: String(causa),
			});
			// Um shard quebrado não impede os outros de serem migrados.
		}
	}

	return relatorio;
}
