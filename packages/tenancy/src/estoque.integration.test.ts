import { manchetes, planejarBaixa } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ajustar, baixar, entradaDeEstoque, lerLotes } from "./estoque-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Estoque contra o banco.
 *
 * O teste que justifica o arquivo é o do último frasco: duas baixas
 * simultâneas, e o estoque **não fica negativo**. Sem o cadeado, as duas
 * passam — e a clínica prometeu um produto que não tem.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_estoque";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let contador = 0;

const HOJE = new Date();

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
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 6 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-est', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-est", { control, shardFor: () => shard })
	).schema;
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

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function produto(tx: any, nome: string, minimo = 0): Promise<string> {
	contador += 1;
	const { rows } = await sql<{ id: string }>`
		insert into products (name, price_cents, minimum_qty)
		values (${`${nome} ${contador}`}, 10000, ${minimo})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

function emDias(n: number): Date {
	const d = new Date(HOJE);
	d.setUTCDate(d.getUTCDate() + n);
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

describe("entrada e saldo", () => {
	it("a compra vira saldo", async () => {
		const lotes = await naClinica(async (tx) => {
			const p = await produto(tx, "Sérum");
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-1",
				venceEm: null,
				quantidade: 10,
				custoUnitarioCents: 5000,
			});
			return lerLotes(tx, p);
		});
		expect(lotes[0]?.quantidade).toBe(10);
	});

	it("o mesmo lote comprado de novo soma, em vez de duplicar", async () => {
		/** Reentrada do mesmo código é reposição, não um lote novo. */
		const lotes = await naClinica(async (tx) => {
			const p = await produto(tx, "Toxina");
			const l = { productId: p, codigo: "L-9", venceEm: emDias(200), custoUnitarioCents: 80000 };
			await entradaDeEstoque(tx, { ...l, quantidade: 5 });
			await entradaDeEstoque(tx, { ...l, quantidade: 3 });
			return lerLotes(tx, p);
		});
		expect(lotes).toHaveLength(1);
		expect(lotes[0]?.quantidade).toBe(8);
	});

	it("o saldo é a soma dos movimentos, não um número guardado", async () => {
		const q = await naClinica(async (tx) => {
			const p = await produto(tx, "Agulha");
			const l = await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-1",
				venceEm: null,
				quantidade: 10,
				custoUnitarioCents: null,
			});
			await ajustar(tx, l, -3, "quebrou na bancada");
			return (await lerLotes(tx, p))[0]?.quantidade;
		});
		expect(q).toBe(7);
	});
});

describe("o estoque não fica negativo", () => {
	it("baixar mais que o saldo é recusado", async () => {
		const r = await naClinica(async (tx) => {
			const p = await produto(tx, "Escasso");
			const l = await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-1",
				venceEm: null,
				quantidade: 2,
				custoUnitarioCents: null,
			});
			return baixar(tx, [{ lotId: l, quantidade: 5 }], { ajuste: "teste" });
		});
		expect(r.baixou).toBe(false);
		expect(!r.baixou && r.disponivel).toBe(2);
	});

	it("duas vendas do último frasco: só uma passa", async () => {
		/**
		 * As duas leem saldo 1 antes de qualquer uma gravar. Sem o `for update`,
		 * as duas passam e o estoque fica em -1 — a clínica prometendo um
		 * produto que não tem.
		 */
		const { p, l } = await naClinica(async (tx) => {
			const p = await produto(tx, "Último");
			const l = await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-1",
				venceEm: null,
				quantidade: 1,
				custoUnitarioCents: null,
			});
			return { p, l };
		});

		let liberar!: () => void;
		const ambas = new Promise<void>((r) => {
			liberar = r;
		});
		let leram = 0;

		const bater = () =>
			naClinica(async (tx) => {
				await lerLotes(tx, p);
				leram += 1;
				if (leram === 2) liberar();
				else await ambas;
				return baixar(tx, [{ lotId: l, quantidade: 1 }], { ajuste: "corrida" });
			});

		const [a, b] = await Promise.all([bater(), bater()]);
		expect([a.baixou, b.baixou].filter(Boolean)).toHaveLength(1);
		expect((await naClinica((tx) => lerLotes(tx, p)))[0]?.quantidade).toBe(0);
	});

	it("uma baixa em vários lotes falha inteira quando um não cobre", async () => {
		/**
		 * Baixar metade e recusar a outra deixaria a venda registrada contra um
		 * estoque que não existe. A transação inteira volta atrás.
		 */
		const saldos = await naClinica(async (tx) => {
			const p = await produto(tx, "Parcial");
			const a = await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-A",
				venceEm: null,
				quantidade: 5,
				custoUnitarioCents: null,
			});
			const b = await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-B",
				venceEm: null,
				quantidade: 1,
				custoUnitarioCents: null,
			});
			const r = await baixar(
				tx,
				[
					{ lotId: a, quantidade: 5 },
					{ lotId: b, quantidade: 3 },
				],
				{ ajuste: "teste" },
			);
			expect(r.baixou).toBe(false);
			return (await lerLotes(tx, p)).map((x) => x.quantidade);
		});

		expect(saldos).toEqual([5, 1]);
	});

	it("o banco recusa consumo com sinal positivo", async () => {
		/** Consumo positivo seria entrada de estoque disfarçada de saída. */
		await expect(
			naClinica(async (tx) => {
				const p = await produto(tx, "Sinal");
				const l = await entradaDeEstoque(tx, {
					productId: p,
					codigo: "L-1",
					venceEm: null,
					quantidade: 1,
					custoUnitarioCents: null,
				});
				await sql`
					insert into stock_movements (lot_id, kind, qty) values (${l}, 'consumption', 5)
				`.execute(tx);
			}),
		).rejects.toThrow(/stock_movements_sinal/);
	});
});

describe("qual lote sai primeiro, contra o banco", () => {
	it("o que vence antes, mesmo comprado depois", async () => {
		const { saldos } = await naClinica(async (tx) => {
			const p = await produto(tx, "Validade");
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-LONGE",
				venceEm: emDias(300),
				quantidade: 5,
				custoUnitarioCents: null,
			});
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-PERTO",
				venceEm: emDias(30),
				quantidade: 5,
				custoUnitarioCents: null,
			});

			const plano = planejarBaixa(await lerLotes(tx, p), p, 2, HOJE);
			if (!plano.ok) throw new Error("esperava plano");
			await baixar(tx, plano.baixas, { ajuste: "teste" });

			const lotes = await lerLotes(tx, p);
			return { saldos: Object.fromEntries(lotes.map((l) => [l.codigo, l.quantidade])) };
		});

		expect(saldos["L-PERTO"]).toBe(3);
		expect(saldos["L-LONGE"]).toBe(5);
	});

	it("lote vencido não é usado, mesmo cheio", async () => {
		const r = await naClinica(async (tx) => {
			const p = await produto(tx, "Vencido");
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-VELHO",
				venceEm: emDias(-5),
				quantidade: 99,
				custoUnitarioCents: null,
			});
			return planejarBaixa(await lerLotes(tx, p), p, 1, HOJE);
		});
		expect(r.ok).toBe(false);
	});
});

describe("as manchetes, com dados do banco", () => {
	it("acabou, acabando e vencendo saem certos", async () => {
		const m = await naClinica(async (tx) => {
			const zerado = await produto(tx, "Zerado");
			const l = await entradaDeEstoque(tx, {
				productId: zerado,
				codigo: "L-1",
				venceEm: null,
				quantidade: 1,
				custoUnitarioCents: null,
			});
			await baixar(tx, [{ lotId: l, quantidade: 1 }], { ajuste: "t" });

			const baixo = await produto(tx, "Acabando", 5);
			await entradaDeEstoque(tx, {
				productId: baixo,
				codigo: "L-1",
				venceEm: null,
				quantidade: 2,
				custoUnitarioCents: null,
			});

			const vencendo = await produto(tx, "Vencendo");
			await entradaDeEstoque(tx, {
				productId: vencendo,
				codigo: "L-1",
				venceEm: emDias(20),
				quantidade: 50,
				custoUnitarioCents: null,
			});

			const lotes = await lerLotes(tx);
			return manchetes(
				lotes.filter((x) => [zerado, baixo, vencendo].includes(x.productId)),
				HOJE,
			);
		});

		expect(m).toEqual({ acabou: 1, acabando: 1, vence: 1 });
	});

	it("a view concorda com o domínio sobre o que vence em 60 dias", async () => {
		/**
		 * A regra existe duas vezes — na view, para a consulta ser rápida, e no
		 * domínio, para ser testável sem banco. Duas versões da mesma regra
		 * divergem, e este teste é o que impede.
		 */
		const { daView, doDominio } = await naClinica(async (tx) => {
			const p = await produto(tx, "Sessenta");
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-DENTRO",
				venceEm: emDias(59),
				quantidade: 5,
				custoUnitarioCents: null,
			});
			await entradaDeEstoque(tx, {
				productId: p,
				codigo: "L-FORA",
				venceEm: emDias(61),
				quantidade: 5,
				custoUnitarioCents: null,
			});

			const { rows } = await sql<{ lot_code: string; vence_em_60: boolean }>`
				select lot_code, vence_em_60 from stock_balances where product_id = ${p}
			`.execute(tx);

			const lotes = await lerLotes(tx, p);
			return {
				daView: Object.fromEntries(rows.map((r) => [r.lot_code, r.vence_em_60])),
				doDominio: Object.fromEntries(
					lotes.map((l) => [
						l.codigo,
						l.venceEm !== null && l.venceEm.getTime() <= emDias(60).getTime(),
					]),
				),
			};
		});

		expect(daView).toEqual({ "L-DENTRO": true, "L-FORA": false });
		expect(doDominio).toEqual(daView);
	});
});
