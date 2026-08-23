import { Kysely, PostgresDialect, sql } from "kysely";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { clearLocationCache, locate } from "./locate";
import { closeAllPools, poolFor, resetPoolRegistry } from "./pools";
import { ensureTemplate, provisionTenant } from "./provision";
import { withTenant } from "./session";

/**
 * O teste mais importante do projeto.
 *
 * PgBouncer em modo transação com **um** servidor no pool. Dezenas de
 * requisições de duas clínicas intercaladas passam pela mesma conexão física.
 * Se o `search_path` for `SET` em vez de `SET LOCAL`, ele sobrevive ao fim da
 * transação, a conexão volta ao pool carregando o schema da clínica anterior, e
 * a próxima consulta lê a tabela errada **com sucesso, sem erro nenhum**.
 *
 * Não há como pegar isso em teste unitário: precisa do PgBouncer, do modo
 * transação e do pool de tamanho 1.
 *
 * Sobre a rede de proteção: `server_reset_query = DISCARD ALL` está no
 * `pgbouncer.ini` porque o critério de aceite pede, mas
 * `server_reset_query_always` fica em 0. Em modo transação o PgBouncer só roda
 * o reset se essa segunda opção estiver ligada — e ligá-la aqui faria o
 * DISCARD ALL limpar o search_path entre transações, mascarando exatamente o
 * bug que este arquivo existe para pegar.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const u = new URL(base);
const urlShardDireto = base.replace(/\/[^/]+$/, "/pelevia_shard_test");

/** Porta do PgBouncer. No CI o serviço publica na mesma porta. */
const PORTA_BOUNCER = Number(process.env.PGBOUNCER_PORT ?? 56432);
const HOST_BOUNCER = process.env.PGBOUNCER_HOST ?? "127.0.0.1";

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shardDireto: Db;
let admin: Db;

const deps = () => ({ control, resolveSecret: () => `${u.username}:${u.password}` });

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	/**
	 * Este e o unico arquivo preso ao nome `pelevia_shard_test`: e o que esta no
	 * `[databases]` do PgBouncer. E ele nao derruba o banco — o PgBouncer mantem
	 * conexao de servidor aberta, e derrubar falharia com "is being accessed by
	 * other users". Limpa os schemas em vez disso.
	 */
	const existe = await sql<{ n: string }>`
		select count(*) as n from pg_database where datname = 'pelevia_shard_test'
	`.execute(admin);
	if (Number(existe.rows[0]?.n) === 0) {
		await sql`create database pelevia_shard_test`.execute(admin);
	}

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shardDireto = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShardDireto, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	const antigos = await sql<{ nspname: string }>`
		select nspname from pg_namespace where nspname ~ '^clinic_'
	`.execute(shardDireto);
	for (const r of antigos.rows) {
		await sql`drop schema ${sql.id(r.nspname)} cascade`.execute(shardDireto);
	}
	await ensureTemplate(shardDireto);

	clearLocationCache();
	resetPoolRegistry();

	// O datasource aponta para o PgBouncer, não para o Postgres. É o caminho
	// que a aplicação usa em produção, e é o único em que o bug aparece.
	await sql`
		insert into datasources (id, host, port, database, secret_ref)
		values ('shard-bouncer', ${HOST_BOUNCER}, ${PORTA_BOUNCER}, 'pelevia_shard_test', 'sm://t')
	`.execute(control);
}, 120_000);

afterAll(async () => {
	// Sem isto o pool do registro segura conexões do bouncer entre execuções.
	await closeAllPools();
	await control?.destroy();
	await shardDireto?.destroy();
	await admin?.destroy();
});

async function clinica(nome: string): Promise<{ tenantId: string; schema: string }> {
	const loc = await provisionTenant({ name: nome }, "shard-bouncer", {
		control,
		shardFor: () => shardDireto,
	});
	await sql`
		insert into ${sql.id(loc.schema)}.clients (name) values (${`Cliente da ${nome}`})
	`.execute(shardDireto);
	return { tenantId: loc.tenantId, schema: loc.schema };
}

describe("duas clínicas intercaladas numa conexão só", () => {
	it("cada resposta traz apenas as linhas da própria clínica", async () => {
		const a = await clinica("Alfa");
		const b = await clinica("Beta");
		clearLocationCache();

		const nomes = async (tenantId: string): Promise<string[]> =>
			withTenant(
				tenantId,
				async (tx) => {
					const r = await sql<{ name: string }>`select name from clients order by name`.execute(tx);
					return r.rows.map((x) => x.name);
				},
				{},
				deps(),
			);

		/**
		 * A sonda é o que dá dente a este teste.
		 *
		 * Só intercalar clínicas **não** detecta `SET` no lugar de `SET LOCAL`:
		 * o `withTenant` reescreve o search_path no começo de toda transação, e
		 * o valor vazado é sobrescrito antes de alguém ler. O vazamento só
		 * aparece para quem usa a conexão **sem** passar pelo `withTenant` — que
		 * é exatamente o que acontece em produção com um health check, uma
		 * métrica ou um caminho que alguém esqueceu de embrulhar.
		 *
		 * Então a sonda vai no meio do tráfego, no mesmo pool, e exige que
		 * `clients` esteja inalcançável. Se estiver alcançável, o search_path da
		 * clínica anterior sobreviveu ao commit.
		 */
		const sonda = async (): Promise<"limpo" | "vazou"> => {
			const db = await poolFor("shard-bouncer", deps());
			try {
				await sql`select count(*) from clients`.execute(db);
				return "vazou";
			} catch {
				return "limpo";
			}
		};

		const rodadas = 30;
		const tarefas: Array<Promise<{ quem: string; r: string[] }>> = [];
		const sondas: Array<Promise<"limpo" | "vazou">> = [];

		for (let i = 0; i < rodadas; i++) {
			tarefas.push(nomes(a.tenantId).then((r) => ({ quem: "Alfa", r })));
			sondas.push(sonda());
			tarefas.push(nomes(b.tenantId).then((r) => ({ quem: "Beta", r })));
			sondas.push(sonda());
		}

		const resultados = await Promise.all(tarefas);
		const leituras = await Promise.all(sondas);

		expect(resultados).toHaveLength(rodadas * 2);
		for (const { quem, r } of resultados) {
			expect(r).toEqual([`Cliente da ${quem}`]);
		}
		expect(leituras.filter((x) => x === "vazou")).toEqual([]);
	});

	it("sequencial e alternado também, que é o caso mais fácil de vazar", async () => {
		const a = await clinica("Gama");
		const b = await clinica("Delta");
		clearLocationCache();

		for (let i = 0; i < 20; i++) {
			const alvo = i % 2 === 0 ? a : b;
			const esperado = i % 2 === 0 ? "Cliente da Gama" : "Cliente da Delta";
			const r = await withTenant(
				alvo.tenantId,
				async (tx) => sql<{ name: string }>`select name from clients`.execute(tx),
				{},
				deps(),
			);
			expect(r.rows.map((x) => x.name)).toEqual([esperado]);
		}
	});

	it("o search_path não vaza para a transação seguinte na mesma conexão", async () => {
		const a = await clinica("Epsilon");
		clearLocationCache();

		await withTenant(a.tenantId, async (tx) => sql`select 1`.execute(tx), {}, deps());

		// Uma consulta sem `withTenant`, na mesma conexão do bouncer, não pode
		// enxergar `clients`: se enxergar, o search_path sobreviveu ao commit.
		const solto = new Kysely({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: `postgres://${u.username}:${u.password}@${HOST_BOUNCER}:${PORTA_BOUNCER}/pelevia_shard_test`,
					max: 1,
				}),
			}),
		});
		try {
			await expect(sql`select count(*) from clients`.execute(solto)).rejects.toThrow(
				/relation .*clients.* does not exist/i,
			);
		} finally {
			await solto.destroy();
		}
	});
});

describe("a configuração do PgBouncer é parte do contrato", () => {
	it("está mesmo em modo transação com um servidor no pool", async () => {
		// Cliente `pg` cru de propósito: o console do PgBouncer não fala o
		// protocolo estendido, e o Kysely sempre parametriza. `query(texto)`
		// sem valores usa o protocolo simples, que é o que o console aceita.
		const consoleAdm = new Client({
			connectionString: `postgres://${u.username}:${u.password}@${HOST_BOUNCER}:${PORTA_BOUNCER}/pgbouncer`,
		});
		await consoleAdm.connect();
		try {
			const { rows } = await consoleAdm.query<{ key: string; value: string }>("show config");
			const cfg = new Map(rows.map((r) => [r.key, r.value]));

			expect(cfg.get("pool_mode")).toBe("transaction");
			expect(cfg.get("default_pool_size")).toBe("1");
			// Critério de aceite: a rede de proteção está configurada…
			expect(cfg.get("server_reset_query")).toBe("DISCARD ALL");
			// …e deliberadamente não roda em modo transação, senão ela mascara
			// o vazamento que este arquivo existe para detectar.
			expect(cfg.get("server_reset_query_always")).toBe("0");
		} finally {
			await consoleAdm.end();
		}
	});

	it("a localização da clínica aponta para o bouncer, não para o Postgres", async () => {
		const a = await clinica("Zeta");
		clearLocationCache();
		const loc = await locate(a.tenantId, { control });
		expect(loc.datasourceId).toBe("shard-bouncer");
	});
});
