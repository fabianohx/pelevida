import { sql, type Transaction } from "kysely";
import { TenantMovingError } from "./errors";
import { type LocateDeps, locate, type TenantLocation } from "./locate";
import { marcarFalha, marcarSucesso, type PoolDeps, poolFor } from "./pools";
import { assertValidSchemaName } from "./schema-name";

/**
 * Erro de conexão, e não erro de aplicação.
 *
 * Sem esta distinção o disjuntor conta violação de restrição como queda de
 * shard, e três formulários preenchidos errado tiram do ar um banco que está
 * perfeitamente vivo.
 *
 * Classe 08 do Postgres é falha de conexão; 57P01/02/03 é o servidor
 * encerrando. O resto vem do sistema operacional, antes de existir resposta.
 */
function ehFalhaDeConexao(e: unknown): boolean {
	const code = (e as { code?: unknown })?.code;
	if (typeof code !== "string") return false;
	return (
		code.startsWith("08") ||
		code === "57P01" ||
		code === "57P02" ||
		code === "57P03" ||
		code === "ECONNREFUSED" ||
		code === "ECONNRESET" ||
		code === "ETIMEDOUT" ||
		code === "ENOTFOUND" ||
		code === "EPIPE"
	);
}

/**
 * A transação de uma clínica, como o resto do sistema a enxerga.
 *
 * Exportada daqui para que `apps/` nunca precise importar `kysely` — nem
 * mesmo como tipo. A regra de lint proíbe, e ela está certa: no dia em que o
 * app importa o tipo, importar o valor vira uma linha de distância.
 */
// biome-ignore lint/suspicious/noExplicitAny: o schema da clínica só ganha tipo na Task 11
export type TenantTx = Transaction<any>;

export interface WithTenantOpts {
	/** Só para o próprio procedimento de mudança de shard. */
	allowWhileFrozen?: boolean;
}

export type TenancyDeps = LocateDeps & PoolDeps;

/**
 * O único caminho até o dado de uma clínica.
 *
 * ## `SET LOCAL`, e por que sem `LOCAL` vaza
 *
 * `SET search_path` sem `LOCAL` é estado de **sessão**. Sob PgBouncer em modo
 * transação — o padrão da maioria dos Postgres gerenciados — a conexão volta ao
 * pool no fim da transação e é entregue a outra requisição **carregando o
 * search_path da clínica anterior**. A próxima consulta lê a tabela da clínica
 * errada, com sucesso, sem erro nenhum. É leitura cruzada silenciosa.
 *
 * Sharding piora: cada shard tem seu pool, então o raio do erro é por shard e
 * invisível dos outros.
 *
 * Quatro defesas, todas necessárias, e esta função é a primeira:
 *
 * 1. `SET LOCAL` dentro de transação explícita — desfeito no commit e no rollback
 * 2. Nenhuma consulta fora daqui — regra de lint proíbe importar pool cru fora de `packages/tenancy`
 * 3. `server_reset_query = DISCARD ALL` em todo PgBouncer, como rede de proteção
 * 4. O teste da Task 8, com pool de tamanho 1 e duas clínicas intercaladas
 *
 * `assertValidSchemaName` roda de novo aqui, depois de já ter rodado no
 * `locate`. Custa nanossegundos e fecha o caso de o catálogo ter sido escrito
 * por outro caminho — o nome vai concatenado como identificador, não como
 * parâmetro.
 */
export async function withTenant<T>(
	tenantId: string,
	// biome-ignore lint/suspicious/noExplicitAny: o schema da clínica só ganha tipo na Task 11
	fn: (tx: Transaction<any>, loc: TenantLocation) => Promise<T>,
	opts: WithTenantOpts = {},
	deps: TenancyDeps = {},
): Promise<T> {
	const loc = await locate(tenantId, deps);

	if (loc.writeFrozen && !opts.allowWhileFrozen) {
		throw new TenantMovingError(tenantId);
	}

	assertValidSchemaName(loc.schema);

	const db = await poolFor(loc.datasourceId, deps);

	try {
		const resultado = await db.transaction().execute(async (tx) => {
			await sql`set local search_path to ${sql.id(loc.schema)}, public`.execute(tx);
			return fn(tx, loc);
		});
		marcarSucesso(loc.datasourceId);
		return resultado;
	} catch (e) {
		if (ehFalhaDeConexao(e)) marcarFalha(loc.datasourceId, deps);
		throw e;
	}
}

/** Exportado para teste: a regra que decide o que conta contra o disjuntor. */
export const __ehFalhaDeConexao = ehFalhaDeConexao;
