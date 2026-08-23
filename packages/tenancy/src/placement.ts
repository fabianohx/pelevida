import type { DatasourceStatus } from "@pelevia/db";

/** O que a política precisa saber de um datasource. Nada além disso. */
export interface DatasourceCapacity {
	id: string;
	status: DatasourceStatus;
	acceptingNew: boolean;
	maxTenants: number;
	tenantCount: number;
}

export class NoCapacityError extends Error {
	constructor(readonly avaliados: number) {
		super(
			`Nenhum datasource aceita clínica nova (${avaliados} avaliados). ` +
				"Isto não é incidente: é o sinal de registrar o próximo shard.",
		);
		this.name = "NoCapacityError";
	}
}

/**
 * Menos carregado entre os que aceitam clínica nova.
 *
 * Função pura, sem banco, porque é a regra que decide onde o dado de uma
 * clínica vai morar pelos próximos anos — e regra assim tem que ser testável
 * sem subir infraestrutura.
 *
 * Chegar no teto **não quebra nada**. Para de aceitar clínica nova naquele
 * shard, que é o aviso de provisionar o próximo.
 */
export function pickDatasource(candidatos: readonly DatasourceCapacity[]): string {
	const elegiveis = candidatos.filter(
		(d) => d.status === "active" && d.acceptingNew && d.tenantCount < d.maxTenants,
	);

	if (elegiveis.length === 0) throw new NoCapacityError(candidatos.length);

	// Empate resolvido pelo id, para o resultado não depender da ordem que o
	// banco devolveu. Provisionamento reprodutível vale mais que sorteio.
	const escolhido = elegiveis.reduce((a, b) => {
		if (a.tenantCount !== b.tenantCount) return a.tenantCount < b.tenantCount ? a : b;
		return a.id < b.id ? a : b;
	});

	return escolhido.id;
}

/**
 * O pin explícito existe para o caso de uma clínica precisar de uma região
 * específica. Ele fura o balanceamento, mas **não** fura o teto nem o status:
 * apontar para um shard cheio ou drenando continua sendo `NoCapacityError`.
 */
export function pickDatasourceWithPin(
	candidatos: readonly DatasourceCapacity[],
	pin: string,
): string {
	const alvo = candidatos.find((d) => d.id === pin);
	if (!alvo) throw new NoCapacityError(candidatos.length);
	return pickDatasource([alvo]);
}
