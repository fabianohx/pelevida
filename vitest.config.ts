import { defineConfig } from "vitest/config";

export default defineConfig({
	// O módulo da tabela de clientes é `.tsx` — ele tem as células. O teste não
	// renderiza nada, mas o arquivo precisa compilar. O `tsconfig` do Next diz
	// `jsx: preserve`, que é para o Next transformar; aqui não há Next.
	oxc: { jsx: { runtime: "automatic" } },
	test: {
		// O código de tela também tem lógica testável: a tabela de clientes monta
		// um modelo sem React, e é onde a contagem viva dos filtros é verificada.
		include: ["packages/*/src/**/*.test.ts", "apps/*/app/**/*.test.ts"],
		// Integração tem config própria: precisa de Postgres.
		exclude: ["**/*.integration.test.ts", "**/node_modules/**"],
		environment: "node",
	},
});
