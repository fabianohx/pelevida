import { defineConfig } from "vitest/config";

/**
 * Integração: precisa de Postgres de verdade. Separado do `pnpm test` para que
 * a suíte unitária continue rodando em milissegundos e sem dependência externa
 * — e para que um teste de integração nunca seja "pulado" em silêncio quando o
 * banco não está lá. Aqui, sem banco, ele falha.
 */
export default defineConfig({
	test: {
		include: ["packages/*/src/**/*.integration.test.ts"],
		/** Recusa rodar contra o banco de desenvolvimento. Veja o arquivo. */
		globalSetup: ["tools/ci/guarda-banco-de-integracao.ts"],
		environment: "node",
		// Um banco, um schema: paralelismo aqui só produziria corrida.
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000,
	},
});
