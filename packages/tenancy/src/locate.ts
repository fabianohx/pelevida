import type { ControlDatabase } from "@pelevia/db";
import type { Kysely } from "kysely";
import { controlDb } from "./control";
import { CatalogUnavailableError, TenantNotFoundError } from "./errors";
import { assertValidSchemaName, InvalidSchemaNameError, type SchemaName } from "./schema-name";

export interface TenantLocation {
	tenantId: string;
	datasourceId: string;
	schema: SchemaName;
	timezone: string;
	writeFrozen: boolean;
	locationVersion: number;
	/** true quando a resposta veio de cache vencido porque o catálogo caiu. */
	stale: boolean;
}

interface Entrada {
	loc: Omit<TenantLocation, "stale">;
	expiraEm: number;
}

/** Quanto tempo uma localização vale sem reconsultar o catálogo. */
const TTL_MS = 30_000;

const cache = new Map<string, Entrada>();

export interface LocateDeps {
	control?: Kysely<ControlDatabase>;
	now?: () => number;
	/** Onde o modo degradado é reportado. Silêncio aqui é como ninguém descobre. */
	onDegraded?: (tenantId: string, causa: unknown) => void;
}

function avisoPadrao(tenantId: string, causa: unknown): void {
	console.warn(
		`[tenancy] catálogo indisponível; servindo localização vencida de ${tenantId}. ` +
			`Escrita continua, mas uma mudança de shard em andamento não seria vista. Causa: ${String(causa)}`,
	);
}

/**
 * Onde esta clínica mora.
 *
 * ## Cache vencido é resposta; palpite não é
 *
 * Com o catálogo fora e cache quente, devolve o que sabe e marca `stale` — o
 * shard continua servindo, que é o ponto de co-locar o catálogo. Com cache
 * frio, **lança**. A tentação é procurar a clínica nos shards conhecidos; isso
 * é adivinhar em que banco está o dado clínico de outra pessoa.
 *
 * `locationVersion` sobe a cada mudança de localização, e é o que uma
 * invalidação carrega. O TTL é o piso; a invalidação é o caminho rápido.
 */
export async function locate(tenantId: string, deps: LocateDeps = {}): Promise<TenantLocation> {
	const agora = deps.now?.() ?? Date.now();
	const emCache = cache.get(tenantId);

	if (emCache && emCache.expiraEm > agora) {
		return { ...emCache.loc, stale: false };
	}

	const control = deps.control ?? controlDb();

	try {
		const linha = await control
			.selectFrom("tenants")
			.select([
				"id",
				"datasource_id",
				"schema_name",
				"timezone",
				"write_frozen_at",
				"location_version",
				"status",
			])
			.where("id", "=", tenantId)
			.executeTakeFirst();

		if (!linha) {
			// Sumiu do catálogo: o cache tem que sumir junto, ou uma clínica
			// removida continua servindo até o TTL vencer.
			cache.delete(tenantId);
			throw new TenantNotFoundError(tenantId);
		}

		assertValidSchemaName(linha.schema_name);

		const loc: Omit<TenantLocation, "stale"> = {
			tenantId: linha.id,
			datasourceId: linha.datasource_id,
			schema: linha.schema_name,
			timezone: linha.timezone,
			writeFrozen: linha.write_frozen_at !== null,
			locationVersion: linha.location_version,
		};

		cache.set(tenantId, { loc, expiraEm: agora + TTL_MS });
		return { ...loc, stale: false };
	} catch (causa) {
		if (causa instanceof TenantNotFoundError) throw causa;

		/**
		 * Nome de schema inválido no catálogo não é queda de catálogo, e tratar
		 * como se fosse seria pior do que o bug original: com cache quente, a
		 * linha envenenada seria mascarada por uma resposta vencida e ninguém
		 * veria. Sobe direto.
		 */
		if (causa instanceof InvalidSchemaNameError) throw causa;

		if (emCache) {
			(deps.onDegraded ?? avisoPadrao)(tenantId, causa);
			return { ...emCache.loc, stale: true };
		}
		throw new CatalogUnavailableError(tenantId, causa);
	}
}

/**
 * Invalida uma clínica. Chamado pelo `moveTenant` e pelo pub/sub que replica a
 * invalidação para as outras instâncias.
 */
export function invalidateLocation(tenantId: string): void {
	cache.delete(tenantId);
}

/** Só para teste, e para o encerramento de um processo. */
export function clearLocationCache(): void {
	cache.clear();
}

/** Quantas clínicas estão em cache. Métrica, não API. */
export function locationCacheSize(): number {
	return cache.size;
}
