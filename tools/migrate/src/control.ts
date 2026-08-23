import { closeControlDb, migrateControlToLatest } from "@pelevia/tenancy";

/**
 * Leva o banco de controle até a última versão.
 *
 *   CONTROL_DATABASE_URL=postgres://... pnpm db:migrate
 *
 * Não importa `pg` nem `kysely`: quem abre conexão é `@pelevia/tenancy`, e a
 * regra vale para ferramenta também. Um CLI que abre o próprio pool é o
 * primeiro lugar onde a fronteira vaza.
 */
async function main(): Promise<void> {
	const { aplicadas, erro } = await migrateControlToLatest();

	for (const nome of aplicadas) console.log(`aplicada  ${nome}`);
	if (aplicadas.length === 0 && !erro) console.log("nada a aplicar; já está na última versão");

	if (erro) {
		console.error(`falhou    ${erro.message}`);
		process.exitCode = 1;
	}
}

try {
	await main();
} finally {
	await closeControlDb();
}
