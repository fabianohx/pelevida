import type { NextConfig } from "next";

const config: NextConfig = {
	// Os pacotes do workspace são consumidos como TypeScript, sem passo de build.
	transpilePackages: [
		"@pelevia/adapters",
		"@pelevia/app-kit",
		"@pelevia/core",
		"@pelevia/ports",
		"@pelevia/tenancy",
		"@pelevia/ui",
	],
	/**
	 * Desligado até as rotas existirem. `typedRoutes` recusa link para página
	 * ainda não escrita, e a navegação é montada antes das telas — religar é
	 * um dos critérios da Task 14.
	 */
	typedRoutes: false,
};

export default config;
