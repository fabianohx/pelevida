import { closeControlDb, migrateAll, poolFor } from "@pelevia/tenancy";

/**
 * Espalha as migrações de clínica pela frota.
 *
 *   CONTROL_DATABASE_URL=postgres://... pnpm db:migrate:tenants [versao]
 *
 * Retomável: rodar de novo depois de uma interrupção continua de onde parou,
 * porque quem decide o que falta é o `kysely_migration` dentro de cada schema.
 */
async function main(): Promise<void> {
	const version = process.argv[2];

	const rel = await migrateAll(
		{
			shardFor: (id) => poolFor(id),
			onProgress: (id, feitos, total) => {
				console.log(`  ${id}: ${feitos}/${total}`);
			},
		},
		version ? { version } : {},
	);

	console.log(`\nalvo: ${rel.version}`);
	let falhou = false;
	for (const d of rel.porDatasource) {
		const detalhe =
			d.status === "done" ? `${d.schemasDone} schema(s), ${d.jaEmDia} já em dia` : (d.erro ?? "");
		console.log(`${d.status.padEnd(7)} ${d.datasourceId}  ${detalhe}`);
		if (d.status === "failed") falhou = true;
	}
	if (falhou) process.exitCode = 1;
}

try {
	await main();
} finally {
	await closeControlDb();
}
