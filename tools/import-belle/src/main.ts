import { importar } from "./importar";

/**
 * A importação, pela linha de comando.
 *
 * Uso:
 *
 *     TENANT_ID=... pnpm --filter @pelevia/import-belle start \
 *       tmp/spreadsheets/atendimentos_24m.xlsx tmp/spreadsheets/vendas_detalhado_12m_a.xlsx
 *
 * Se falhar, **derrube o schema e provisione de novo**. A importação é uma
 * transação só, então o banco volta sozinho; o que não volta é a confiança em
 * um schema que já teve metade de uma clínica dentro.
 */
async function principal(): Promise<void> {
	const tenantId = process.env.TENANT_ID;
	if (!tenantId) throw new Error("TENANT_ID não definida.");

	const [atendimentos, vendas] = process.argv.slice(2);
	if (!atendimentos || !vendas) {
		throw new Error("Uso: start <atendimentos.xlsx> <vendas.xlsx>");
	}

	const { texto } = await importar(tenantId, { atendimentos, vendas });
	console.log(texto);
}

principal().catch((e) => {
	console.error("[import-belle] falhou:", e instanceof Error ? e.message : e);
	console.error("Derrube o schema e provisione de novo antes de tentar outra vez.");
	process.exit(1);
});
