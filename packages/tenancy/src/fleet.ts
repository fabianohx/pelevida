import { Client } from "pg";

/**
 * Operações de frota que acontecem **antes** de existir um banco para conectar.
 *
 * `create database` não roda em transação, não aceita parâmetro e não passa por
 * `withTenant` — é operação de servidor, não de clínica. Mora aqui porque a
 * regra 1 diz que quem abre conexão é `packages/tenancy`, e uma ferramenta que
 * abre a própria conexão é o primeiro lugar onde a fronteira vaza.
 */

/** `^[a-z][a-z0-9_]{2,62}$`. O nome vai concatenado; não há alternativa. */
const NOME_VALIDO = /^[a-z][a-z0-9_]{2,62}$/;

export class NomeDeBancoInvalidoError extends Error {
	constructor(nome: string) {
		super(
			`Nome de banco inválido: ${JSON.stringify(nome)}. ` +
				"Só minúscula, dígito e sublinhado — o nome é concatenado no `create database`, " +
				"que não aceita parâmetro.",
		);
		this.name = "NomeDeBancoInvalidoError";
	}
}

export function assertNomeDeBanco(nome: string): void {
	if (!NOME_VALIDO.test(nome)) throw new NomeDeBancoInvalidoError(nome);
}

/**
 * Cria o banco se ele não existir. Idempotente.
 *
 * @param urlDoServidor qualquer URL no mesmo servidor; a conexão é feita ao
 *   banco `postgres`, porque não dá para criar um banco estando dentro dele.
 */
export async function ensureDatabase(urlDoServidor: string, nome: string): Promise<boolean> {
	assertNomeDeBanco(nome);

	const c = new Client({ connectionString: urlDoServidor.replace(/\/[^/]+$/, "/postgres") });
	await c.connect();
	try {
		const { rows } = await c.query("select 1 from pg_database where datname = $1", [nome]);
		if (rows.length > 0) return false;
		await c.query(`create database "${nome}"`);
		return true;
	} finally {
		await c.end();
	}
}
