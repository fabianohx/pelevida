import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { MotorIndisponivelError, TenantNotFoundError } from "./errors";
import { motorDaClinica } from "./motor-repo";

/**
 * Qual motor de IA atende cada clínica.
 *
 * Contra Postgres de verdade porque metade do que está sob teste **é** o banco:
 * a chave estrangeira, o check de `kind` e o de preço não negativo são as
 * travas que impedem uma configuração impossível de existir. Testar isso com
 * um Kysely de mentira provaria só que o TypeScript compila.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
let control: Kysely<any>;

const deps = (engineIdPadrao?: string) => ({
	control,
	resolveSecret: (ref: string) => `chave-de-${ref}`,
	engineIdPadrao,
});

beforeAll(async () => {
	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;
}, 90_000);

afterAll(async () => {
	await control?.destroy();
});

beforeEach(async () => {
	await sql`delete from tenants`.execute(control);
	await sql`delete from llm_engines`.execute(control);
	await sql`delete from datasources`.execute(control);
	await sql`
		insert into datasources (id, host, port, database, secret_ref)
		values ('shard-01', 'localhost', 5432, 'pelevia_shard_motor', 'sm://t')
	`.execute(control);
});

async function motor(
	id: string,
	extra: { status?: string; kind?: string; model?: string } = {},
): Promise<void> {
	await sql`
		insert into llm_engines
			(id, kind, model, secret_ref, price_in, price_out, price_cache_read, price_cache_write, status)
		values (
			${id},
			${extra.kind ?? "anthropic"},
			${extra.model ?? "claude-haiku-4-5"},
			${`sm://${id}`},
			1.00, 5.00, 0.10, 1.25,
			${extra.status ?? "active"}
		)
	`.execute(control);
}

async function clinica(nome: string, engineId: string | null): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into tenants (datasource_id, schema_name, name, llm_engine_id)
		values ('shard-01', ${`clinic_${nome}`}, ${nome}, ${engineId})
		returning id
	`.execute(control);
	const id = rows[0]?.id;
	if (!id) throw new Error("clínica não inserida");
	return id;
}

describe("o motor de cada clínica", () => {
	it("sem motor fixo, usa o padrão da plataforma", async () => {
		await motor("anthropic-haiku");
		const id = await clinica("aaaaa1", null);

		const m = await motorDaClinica(id, deps("anthropic-haiku"));

		expect(m.id).toBe("anthropic-haiku");
		expect(m.model).toBe("claude-haiku-4-5");
	});

	/**
	 * O caso que dá sentido ao catálogo: duas clínicas, dois motores, e é a
	 * plataforma que decide qual — sem tela e sem a clínica saber.
	 */
	it("com motor fixo, usa o dela e ignora o padrão", async () => {
		await motor("anthropic-haiku");
		await motor("anthropic-opus", { model: "claude-opus-5" });
		const barata = await clinica("aaaaa2", null);
		const cara = await clinica("aaaaa3", "anthropic-opus");

		const [a, b] = await Promise.all([
			motorDaClinica(barata, deps("anthropic-haiku")),
			motorDaClinica(cara, deps("anthropic-haiku")),
		]);

		expect(a.model).toBe("claude-haiku-4-5");
		expect(b.model).toBe("claude-opus-5");
	});

	it("traz a chave resolvida pela referência, nunca do banco", async () => {
		await motor("anthropic-haiku");
		const id = await clinica("aaaaa4", null);

		const m = await motorDaClinica(id, deps("anthropic-haiku"));

		expect(m.apiKey).toBe("chave-de-sm://anthropic-haiku");
	});

	/**
	 * `numeric` chega do driver como string. Sem a conversão, o cálculo de custo
	 * viraria concatenação e o relatório mentiria sem estourar nada.
	 */
	it("converte os quatro preços para número", async () => {
		await motor("anthropic-haiku");
		const id = await clinica("aaaaa5", null);

		const { preco } = await motorDaClinica(id, deps("anthropic-haiku"));

		expect(preco).toEqual({
			entrada: 1,
			saida: 5,
			leituraDeCache: 0.1,
			escritaDeCache: 1.25,
		});
	});
});

describe("o que tem que falhar em vez de virar padrão silencioso", () => {
	it("motor fora do catálogo estoura", async () => {
		const id = await clinica("bbbbb1", null);

		await expect(motorDaClinica(id, deps("nao-existe"))).rejects.toThrow(MotorIndisponivelError);
	});

	/**
	 * Aposentado continua no catálogo de propósito: a execução do mês passado
	 * aponta para ele e o relatório de custo precisa da linha. O que não pode é
	 * uma clínica **nova** cair nele.
	 */
	it("motor aposentado estoura, mesmo estando no catálogo", async () => {
		await motor("anthropic-velho", { status: "retired" });
		const id = await clinica("bbbbb2", "anthropic-velho");

		await expect(motorDaClinica(id, deps())).rejects.toThrow(/aposentado/);
	});

	it("sem motor fixo e sem padrão configurado, estoura dizendo qual variável falta", async () => {
		const id = await clinica("bbbbb3", null);

		await expect(motorDaClinica(id, deps())).rejects.toThrow(/LLM_ENGINE_PADRAO/);
	});

	it("clínica que não existe é 404, não motor indisponível", async () => {
		await expect(motorDaClinica("00000000-0000-0000-0000-000000000000", deps("x"))).rejects.toThrow(
			TenantNotFoundError,
		);
	});
});

describe("o banco recusa configuração impossível", () => {
	it("kind que não tem adaptador", async () => {
		await expect(motor("openai-qualquer", { kind: "openai_chat" })).rejects.toThrow(
			/llm_engines_kind_conhecido/,
		);
	});

	it("clínica apontando para motor que não existe", async () => {
		await expect(clinica("ccccc1", "fantasma")).rejects.toThrow(/llm_engine_id/);
	});

	it("preço negativo", async () => {
		await expect(
			sql`
				insert into llm_engines
					(id, kind, model, secret_ref, price_in, price_out, price_cache_read, price_cache_write)
				values ('errado', 'anthropic', 'm', 'sm://e', -1, 5, 0.1, 1.25)
			`.execute(control),
		).rejects.toThrow(/llm_engines_preco_nao_negativo/);
	});
});
