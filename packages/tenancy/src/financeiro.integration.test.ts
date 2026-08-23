import { conciliar, projetar } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	gerarRecebivel,
	gravarLancamento,
	lerEmAberto,
	lerFechamento,
	lerLancamentos,
	quitar,
	vendasLiquidasDoDia,
} from "./financeiro-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Financeiro contra o banco.
 *
 * Dois critérios: a **taxa é uma coluna própria** — receita líquida real só
 * existe assim — e o fechamento **concilia contra a soma das vendas**, que é
 * uma segunda fonte escrita por outro caminho.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_fin";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let cliente: string;
let servico: string;

const DIA = new Date("2026-09-01T12:00:00Z");

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin);
	await sql`create database ${sql.id(NOME)}`.execute(admin);

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shard = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-fin', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-fin", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const c = await sql<{ id: string }>`
			insert into clients (name) values ('Cliente') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Radiofrequência', 60, 30000) returning id
		`.execute(tx);
		return { c: c.rows[0]?.id as string, s: s.rows[0]?.id as string };
	});
	cliente = ids.c;
	servico = ids.s;
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

beforeEach(async () => {
	await naClinica(async (tx) => {
		await sql`delete from financial_entries`.execute(tx);
		await sql`delete from sale_items`.execute(tx);
		await sql`delete from sales`.execute(tx);
	});
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function vender(tx: any, liquidoCents: number, quando = DIA): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
		values (${cliente}, ${quando}, ${liquidoCents}, 0, ${liquidoCents})
		returning id
	`.execute(tx);
	const saleId = rows[0]?.id as string;
	await sql`
		insert into sale_items (sale_id, kind, service_id, description, quantity,
		                        unit_cents, discount_cents, net_cents)
		values (${saleId}, 'service', ${servico}, 'Radiofrequência', 1, ${liquidoCents}, 0,
		        ${liquidoCents})
	`.execute(tx);
	return saleId;
}

describe("a taxa é uma coluna própria", () => {
	it("o banco recusa taxa em Pix", async () => {
		/**
		 * Aceitar faria a soma de taxas do mês incluir um número que não é taxa,
		 * e a clínica concluir que o cartão custa menos do que custa.
		 */
		await expect(
			naClinica((tx) =>
				gravarLancamento(tx, {
					direcao: "receivable",
					contraparte: "X",
					saleId: null,
					valorCents: 10000,
					taxaCents: 500,
					venceEm: DIA,
					metodo: "pix",
					categoria: null,
				}),
			),
		).rejects.toThrow(/taxa_so_em_cartao/);
	});

	it("o banco recusa taxa maior que o valor", async () => {
		await expect(
			naClinica((tx) =>
				gravarLancamento(tx, {
					direcao: "receivable",
					contraparte: "X",
					saleId: null,
					valorCents: 100,
					taxaCents: 500,
					venceEm: DIA,
					metodo: "card",
					categoria: null,
				}),
			),
		).rejects.toThrow(/financial_entries_taxa/);
	});

	it("o fechamento separa bruto, taxa e líquido", async () => {
		const f = await naClinica(async (tx) => {
			const id = await gravarLancamento(tx, {
				direcao: "receivable",
				contraparte: "Cliente",
				saleId: null,
				valorCents: 500000,
				taxaCents: 19000,
				venceEm: DIA,
				metodo: "card",
				categoria: "Venda",
			});
			await quitar(tx, id, DIA);
			return lerFechamento(tx, DIA);
		});

		expect(f.recebidoBrutoCents).toBe(500000);
		expect(f.taxasCents).toBe(19000);
		expect(f.recebidoLiquidoCents).toBe(481000);
	});
});

describe("a venda gera o recebível", () => {
	it("dinheiro cai no dia e já nasce quitado", async () => {
		const { fechamento, abertos } = await naClinica(async (tx) => {
			const saleId = await vender(tx, 30000);
			await gerarRecebivel(tx, {
				saleId,
				clientId: cliente,
				liquidoCents: 30000,
				metodo: "cash",
				quando: DIA,
			});
			return {
				fechamento: await lerFechamento(tx, DIA),
				abertos: await lerEmAberto(tx, new Date("2027-01-01T12:00:00Z")),
			};
		});

		expect(fechamento.recebidoLiquidoCents).toBe(30000);
		expect(abertos).toHaveLength(0);
	});

	it("cartão fica em aberto, com a taxa calculada", async () => {
		/**
		 * O dinheiro do cartão cai dias depois. Tratar igual a dinheiro faria a
		 * projeção mostrar um caixa que ainda não existe.
		 */
		const { fechamento, abertos } = await naClinica(async (tx) => {
			const saleId = await vender(tx, 100000);
			await gerarRecebivel(tx, {
				saleId,
				clientId: cliente,
				liquidoCents: 100000,
				metodo: "card",
				percentualDoCartao: 3.8,
				quando: DIA,
			});
			return {
				fechamento: await lerFechamento(tx, DIA),
				abertos: await lerEmAberto(tx, new Date("2027-01-01T12:00:00Z")),
			};
		});

		expect(fechamento.recebidoLiquidoCents).toBe(0);
		expect(abertos).toHaveLength(1);
		expect(abertos[0]?.taxaCents).toBe(3800);
		expect(abertos[0]?.valorCents).toBe(100000);
	});

	it("a data de vencimento do cartão é no futuro, não hoje", async () => {
		const vence = await naClinica(async (tx) => {
			const saleId = await vender(tx, 100000);
			await gerarRecebivel(tx, {
				saleId,
				clientId: cliente,
				liquidoCents: 100000,
				metodo: "card",
				quando: DIA,
			});
			return (await lerLancamentos(tx, DIA, new Date("2027-01-01T12:00:00Z")))[0]?.venceEm;
		});

		expect((vence as Date).getTime()).toBeGreaterThan(DIA.getTime());
	});
});

describe("quitar", () => {
	it("quitar duas vezes não move a entrada de dia", async () => {
		/** Um fechamento fechado ontem mudaria hoje. */
		const { segunda, fechamentoDeOntem } = await naClinica(async (tx) => {
			const id = await gravarLancamento(tx, {
				direcao: "receivable",
				contraparte: "X",
				saleId: null,
				valorCents: 10000,
				taxaCents: 0,
				venceEm: DIA,
				metodo: "pix",
				categoria: null,
			});
			await quitar(tx, id, DIA);
			const segunda = await quitar(tx, id, new Date("2026-09-02T12:00:00Z"));
			return {
				segunda,
				fechamentoDeOntem: await lerFechamento(tx, DIA),
			};
		});

		expect(segunda).toBe(false);
		expect(fechamentoDeOntem.recebidoLiquidoCents).toBe(10000);
	});

	it("o em aberto usa o índice parcial e não traz quitado", async () => {
		const abertos = await naClinica(async (tx) => {
			for (let i = 0; i < 3; i++) {
				const id = await gravarLancamento(tx, {
					direcao: "payable",
					contraparte: `Fornecedor ${i}`,
					saleId: null,
					valorCents: 1000 * (i + 1),
					taxaCents: 0,
					venceEm: DIA,
					metodo: "boleto",
					categoria: null,
				});
				if (i === 0) await quitar(tx, id, DIA);
			}
			return lerEmAberto(tx, new Date("2027-01-01T12:00:00Z"));
		});
		expect(abertos).toHaveLength(2);
	});

	it("o índice parcial existe mesmo", async () => {
		/**
		 * Critério explícito da tarefa. Um índice cheio funcionaria e seria
		 * lento; a checagem é do `where`, não da existência.
		 */
		const { rows } = await naClinica((tx) =>
			sql<{ indexdef: string }>`
				select indexdef from pg_indexes
				where schemaname = ${clinica} and indexname = 'financial_entries_pendentes'
			`.execute(tx),
		);
		expect(rows[0]?.indexdef).toMatch(/WHERE \(settled_on IS NULL\)/i);
	});
});

describe("a conciliação do dia", () => {
	it("bate quando o financeiro reflete as vendas", async () => {
		/**
		 * As duas somas vêm de tabelas diferentes, escritas por caminhos
		 * diferentes. Comparar duas somas da mesma tabela não concilia nada.
		 */
		const c = await naClinica(async (tx) => {
			const saleId = await vender(tx, 30000);
			await gerarRecebivel(tx, {
				saleId,
				clientId: cliente,
				liquidoCents: 30000,
				metodo: "pix",
				quando: DIA,
			});
			return conciliar(await lerFechamento(tx, DIA), await vendasLiquidasDoDia(tx, DIA));
		});

		expect(c.bate).toBe(true);
	});

	it("venda sem lançamento é apontada, com o lado certo", async () => {
		const c = await naClinica(async (tx) => {
			await vender(tx, 30000);
			return conciliar(await lerFechamento(tx, DIA), await vendasLiquidasDoDia(tx, DIA));
		});

		expect(c.bate).toBe(false);
		expect(c.explicacao).toMatch(/venda sem lançamento/);
	});

	it("venda cancelada sai dos dois lados", async () => {
		/**
		 * Se saísse só de um, toda venda cancelada viraria uma divergência a
		 * investigar — e a conciliação vira ruído que ninguém lê.
		 */
		const c = await naClinica(async (tx) => {
			const saleId = await vender(tx, 30000);
			await sql`update sales set status = 'cancelled' where id = ${saleId}`.execute(tx);
			return conciliar(await lerFechamento(tx, DIA), await vendasLiquidasDoDia(tx, DIA));
		});

		expect(c.vendasLiquidasCents).toBe(0);
		expect(c.bate).toBe(true);
	});
});

describe("a projeção sai do que está em aberto", () => {
	it("o dia em que o caixa vira aparece", async () => {
		const p = await naClinica(async (tx) => {
			await gravarLancamento(tx, {
				direcao: "payable",
				contraparte: "Aluguel",
				saleId: null,
				valorCents: 500000,
				taxaCents: 0,
				venceEm: new Date("2026-09-05T12:00:00Z"),
				metodo: "boleto",
				categoria: "Fixo",
			});
			const abertos = await lerEmAberto(tx, new Date("2026-09-30T12:00:00Z"));
			return projetar(abertos, DIA, 10, 100000);
		});

		expect(p[4]?.acumuladoCents).toBe(-400000);
		expect(p[3]?.acumuladoCents).toBe(100000);
	});
});
