/** Os erros que atravessam a fronteira da tenancy. Cada um vira um HTTP diferente. */

/** A clínica está congelada para escrita durante uma mudança de shard. → 503 + Retry-After */
export class TenantMovingError extends Error {
	constructor(readonly tenantId: string) {
		super(
			`Clínica ${tenantId} está em mudança de shard e congelada para escrita. ` +
				"A janela é de segundos; a UI mostra manutenção, não erro.",
		);
		this.name = "TenantMovingError";
	}
}

/** → 404 */
export class TenantNotFoundError extends Error {
	constructor(readonly tenantId: string) {
		super(`Clínica ${tenantId} não existe no catálogo.`);
		this.name = "TenantNotFoundError";
	}
}

/**
 * O catálogo caiu e não há cache para esta clínica. → 503
 *
 * Existe para nunca virar um palpite. Sem saber em que shard a clínica mora, a
 * única resposta correta é falhar: chutar o shard errado é ler o dado de outra.
 */
export class CatalogUnavailableError extends Error {
	constructor(
		readonly tenantId: string,
		readonly causa: unknown,
	) {
		super(
			`Catálogo indisponível e sem cache para ${tenantId}. ` +
				"Falhar aqui é obrigatório: sem localização não há palpite seguro.",
		);
		this.name = "CatalogUnavailableError";
	}
}

/** O shard está fora, ou o disjuntor abriu. → 503, sem derrubar os outros shards */
export class DatasourceUnavailableError extends Error {
	constructor(
		readonly datasourceId: string,
		readonly motivo: string,
	) {
		super(`Datasource ${datasourceId} indisponível: ${motivo}`);
		this.name = "DatasourceUnavailableError";
	}
}

/** O segredo do datasource não foi encontrado. Erro de operação, não de runtime. */
export class SecretNotFoundError extends Error {
	constructor(readonly secretRef: string) {
		super(`Segredo ${secretRef} não resolvido. Credencial nunca vem do Postgres.`);
		this.name = "SecretNotFoundError";
	}
}
