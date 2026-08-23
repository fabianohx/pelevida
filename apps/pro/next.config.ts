import type { NextConfig } from "next";

const config: NextConfig = {
	transpilePackages: [
		"@pelevia/adapters",
		"@pelevia/app-kit",
		"@pelevia/core",
		"@pelevia/ports",
		"@pelevia/tenancy",
		"@pelevia/ui",
	],
	typedRoutes: false,
};

export default config;
