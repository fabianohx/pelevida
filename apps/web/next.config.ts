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
	experimental: {
		/**
		 * O teto de corpo de Server Action, para a importação do Belle caber.
		 *
		 * O padrão é 1 MB e o export de atendimentos de **dois anos** de uma
		 * clínica pequena já tem 936 KB — somado ao de vendas, estoura. O sintoma
		 * é um 500 com "Body exceeded 1 MB limit" no log do servidor e nada de
		 * útil na tela, que é o pior jeito de descobrir.
		 *
		 * 32 MB cobre uma clínica grande com folga. Não é ilimitado de propósito:
		 * o corpo inteiro fica em memória antes de a ação começar, e um teto
		 * ausente é como um upload errado derruba o processo que atende a frota.
		 */
		serverActions: { bodySizeLimit: "32mb" },
	},
};

export default config;
