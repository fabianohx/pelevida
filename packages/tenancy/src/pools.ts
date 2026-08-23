import type { ControlDatabase } from "@pelevia/db";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { controlDb } from "./control";
import { DatasourceUnavailableError, SecretNotFoundError } from "./errors";

/**
 * Um pool por datasource, com disjuntor por datasource.
 *
 * O escopo é o ponto: um shard morto tem que abrir **o disjuntor dele** e
 * deixar os outros servindo. Um disjuntor global transformaria a queda de um
 * shard numa queda da plataforma, que é exatamente o que sharding deveria
 * evitar.
 */

export type EstadoDisjuntor = "fechado" | "aberto" | "meio-aberto";

/** Falhas seguidas antes de abrir. Uma só é ruído de rede. */
const LIMITE_FALHAS = 3;
/** Quanto espera antes de deixar uma chamada testar o shard de novo. */
const ESPERA_MS = 10_000;

// biome-ignore lint/suspicious/noExplicitAny: o schema da clínica só ganha tipo na Task 11
type ShardDb = Kysely<any>;

interface Registro {
	kysely: ShardDb;
	pool: Pool;
	falhas: number;
	abertoAte: number;
}

const registros = new Map<string, Registro>();

export type SecretResolver = (secretRef: string) => Promise<string> | string;

/**
 * A senha nunca sai do Postgres — `datasources.secret_ref` é só a chave.
 * O padrão lê do ambiente para desenvolvimento e CI; em produção isto aponta
 * para o gerenciador de segredo.
 */
const resolverPadrao: SecretResolver = (ref) => {
	const chave = `PELEVIA_SECRET_${ref.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;
	const valor = process.env[chave];
	if (!valor) throw new SecretNotFoundError(ref);
	return valor;
};

export interface PoolDeps {
	control?: Kysely<ControlDatabase>;
	resolveSecret?: SecretResolver;
	now?: () => number;
	/** Injetado nos testes para não depender de um servidor real. */
	criarPool?: (cfg: { connectionString: string }) => Pool;
}

async function abrirRegistro(datasourceId: string, deps: PoolDeps): Promise<Registro> {
	const control = deps.control ?? controlDb();
	const ds = await control
		.selectFrom("datasources")
		.select(["host", "port", "database", "secret_ref", "status"])
		.where("id", "=", datasourceId)
		.executeTakeFirst();

	if (!ds) throw new DatasourceUnavailableError(datasourceId, "não está no catálogo");
	if (ds.status === "offline")
		throw new DatasourceUnavailableError(datasourceId, "marcado offline");

	const senha = await (deps.resolveSecret ?? resolverPadrao)(ds.secret_ref);
	const url = `postgres://${senha}@${ds.host}:${ds.port}/${ds.database}`;

	const pool =
		deps.criarPool?.({ connectionString: url }) ?? new Pool({ connectionString: url, max: 10 });
	// Um erro em conexão ociosa derruba o processo se ninguém escutar.
	pool.on("error", () => marcarFalha(datasourceId, deps));

	const reg: Registro = {
		pool,
		kysely: new Kysely({ dialect: new PostgresDialect({ pool }) }),
		falhas: 0,
		abertoAte: 0,
	};
	registros.set(datasourceId, reg);
	return reg;
}

function estado(reg: Registro, agora: number): EstadoDisjuntor {
	if (reg.abertoAte === 0) return "fechado";
	return agora >= reg.abertoAte ? "meio-aberto" : "aberto";
}

export function circuitState(datasourceId: string, now = Date.now()): EstadoDisjuntor {
	const reg = registros.get(datasourceId);
	return reg ? estado(reg, now) : "fechado";
}

export function marcarFalha(datasourceId: string, deps: PoolDeps = {}): void {
	const reg = registros.get(datasourceId);
	if (!reg) return;
	reg.falhas += 1;
	if (reg.falhas >= LIMITE_FALHAS) {
		reg.abertoAte = (deps.now?.() ?? Date.now()) + ESPERA_MS;
	}
}

export function marcarSucesso(datasourceId: string): void {
	const reg = registros.get(datasourceId);
	if (!reg) return;
	reg.falhas = 0;
	reg.abertoAte = 0;
}

/**
 * O Kysely daquele shard, com o disjuntor consultado antes.
 *
 * Meio-aberto deixa **uma** chamada passar: se ela vai bem, `marcarSucesso`
 * fecha; se vai mal, `marcarFalha` reabre a janela. Não há contador de
 * tentativas em meio-aberto de propósito — a próxima chamada é o teste.
 */
export async function poolFor(datasourceId: string, deps: PoolDeps = {}): Promise<ShardDb> {
	const agora = deps.now?.() ?? Date.now();
	const existente = registros.get(datasourceId);

	if (existente && estado(existente, agora) === "aberto") {
		throw new DatasourceUnavailableError(
			datasourceId,
			`disjuntor aberto por mais ${Math.ceil((existente.abertoAte - agora) / 1000)}s`,
		);
	}

	return (existente ?? (await abrirRegistro(datasourceId, deps))).kysely;
}

/** Checagem barata, usada antes de enfileirar lote e pelo monitor. */
export async function healthy(datasourceId: string, deps: PoolDeps = {}): Promise<boolean> {
	try {
		const db = await poolFor(datasourceId, deps);
		await sql`select 1`.execute(db);
		marcarSucesso(datasourceId);
		return true;
	} catch {
		marcarFalha(datasourceId, deps);
		return false;
	}
}

export async function closeAllPools(): Promise<void> {
	for (const reg of registros.values()) await reg.kysely.destroy();
	registros.clear();
}

/** Só para teste. */
export function resetPoolRegistry(): void {
	registros.clear();
}
