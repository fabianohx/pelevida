import {
	calcularVenda,
	type ItemDaVenda,
	situacaoImportada,
	type VendaCalculada,
} from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ensureTemplate, provisionTenant } from "./provision";
import {
	cancelarVenda,
	gravarVenda,
	lerVendas,
	receitaDoPeriodo,
	receitaPorCliente,
	receitaPorServico,
} from "./venda-repo";

/**
 * Venda contra o banco.
 *
 * O teste que justifica o arquivo é o do critério: **cancelada e suspensa
 * ficam fora da receita em todo lugar**. "Todo lugar" aqui quer dizer todas as
 * funções que somam dinheiro, enumeradas e conferidas de uma vez — e o banco
 * calculando a coluna sozinho, sem a aplicação poder mentir para ele.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_venda";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let cliente: string;
let servico: string;
let produto: string;

const ONTEM = new Date("2026-08-20T15:00:00Z");
const JANELA = { de: new Date("2026-08-20T00:00:00Z"), ate: new Date("2026-08-21T00:00:00Z") };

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
		values ('shard-venda', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-venda", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const c = await sql<{ id: string }>`
			insert into clients (name) values ('Cliente') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Radiofrequência', 60, 30000) returning id
		`.execute(tx);
		const p = await sql<{ id: string }>`
			insert into products (name, price_cents) values ('Sérum', 12000) returning id
		`.execute(tx);
		return {
			c: c.rows[0]?.id as string,
			s: s.rows[0]?.id as string,
			p: p.rows[0]?.id as string,
		};
	});
	cliente = ids.c;
	servico = ids.s;
	produto = ids.p;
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
		await sql`delete from sale_items`.execute(tx);
		await sql`delete from sales`.execute(tx);
	});
});

const item = (over: Partial<ItemDaVenda> = {}): ItemDaVenda => ({
	especie: "service",
	serviceId: servico,
	productId: null,
	descricao: "Radiofrequência",
	quantidade: 1,
	unitarioCents: 30000,
	descontoCents: 0,
	sessoes: null,
	...over,
});

function calcular(itens: ItemDaVenda[], geral = 0): VendaCalculada {
	const r = calcularVenda({ itens, descontoGeralCents: geral });
	if (!r.ok) throw new Error(`recusada: ${JSON.stringify(r.recusas)}`);
	return r.venda;
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function vender(tx: any, itens: ItemDaVenda[], geral = 0): Promise<string> {
	return gravarVenda(tx, {
		clientId: cliente,
		soldBy: null,
		soldAt: ONTEM,
		venda: calcular(itens, geral),
		status: "confirmed",
	});
}

describe("registrar uma venda", () => {
	it("grava a venda e os itens", async () => {
		const n = await naClinica(async (tx) => {
			await vender(tx, [item(), item({ especie: "product", productId: produto, serviceId: null })]);
			const { rows } = await sql<{ n: string }>`select count(*) as n from sale_items`.execute(tx);
			return Number(rows[0]?.n);
		});
		expect(n).toBe(2);
	});

	it("a descrição fica congelada na venda", async () => {
		/** Renomear o serviço amanhã não pode reescrever o recibo de hoje. */
		const descricao = await naClinica(async (tx) => {
			await vender(tx, [item({ descricao: "Radiofrequência facial" })]);
			await sql`update services set name = 'Outro nome' where id = ${servico}`.execute(tx);
			const { rows } = await sql<{ description: string }>`
				select description from sale_items
			`.execute(tx);
			return rows[0]?.description;
		});
		expect(descricao).toBe("Radiofrequência facial");
	});

	it("o banco recusa uma venda cuja conta não fecha", async () => {
		/**
		 * A aritmética também vive no domínio. Esta é a que sobrevive à
		 * importação de histórico, que não passa pelo domínio.
		 */
		await expect(
			naClinica((tx) =>
				sql`
					insert into sales (client_id, gross_cents, discount_cents, net_cents)
					values (${cliente}, 30000, 5000, 30000)
				`.execute(tx),
			),
		).rejects.toThrow(/sales_fecha_a_conta/);
	});

	it("o banco recusa pacote sem serviço e sem sessões", async () => {
		await expect(
			naClinica(async (tx) => {
				const id = await vender(tx, [item()]);
				await sql`
					insert into sale_items
						(sale_id, kind, description, quantity, unit_cents, discount_cents, net_cents)
					values (${id}, 'package', 'Pacote solto', 1, 10000, 0, 10000)
				`.execute(tx);
			}),
		).rejects.toThrow(/sale_items_pacote_tem_lastro/);
	});
});

describe("cancelada e suspensa ficam fora da receita, em todo lugar", () => {
	it("as três funções de soma concordam, e nenhuma vê a cancelada", async () => {
		/**
		 * O critério da tarefa, com as funções de dinheiro enumeradas. Se
		 * amanhã aparecer uma quarta, ela tem que entrar aqui — e
		 * `tools/ci/check-receita.py` recusa uma que some de `sales` direto.
		 */
		const { periodo, porCliente, porServico } = await naClinica(async (tx) => {
			await vender(tx, [item()]);
			const cancelada = await vender(tx, [item({ unitarioCents: 99999 })]);
			await cancelarVenda(tx, cancelada, "cliente desistiu");

			return {
				periodo: await receitaDoPeriodo(tx, JANELA.de, JANELA.ate),
				porCliente: await receitaPorCliente(tx, JANELA.de, JANELA.ate),
				porServico: await receitaPorServico(tx, JANELA.de, JANELA.ate),
			};
		});

		expect(periodo.liquidoCents).toBe(30000);
		expect(periodo.vendas).toBe(1);
		expect(porCliente).toEqual([{ clientId: cliente, liquidoCents: 30000 }]);
		expect(porServico.reduce((s, r) => s + r.liquidoCents, 0)).toBe(30000);
	});

	it("venda suspensa também não conta", async () => {
		const receita = await naClinica(async (tx) => {
			await gravarVenda(tx, {
				clientId: cliente,
				soldBy: null,
				soldAt: ONTEM,
				venda: calcular([item()]),
				status: "suspended",
			});
			return receitaDoPeriodo(tx, JANELA.de, JANELA.ate);
		});
		expect(receita.liquidoCents).toBe(0);
	});

	it("a coluna que decide é calculada pelo banco e não aceita ser preenchida", async () => {
		/**
		 * Coluna gerada e não gatilho: gatilho desabilitado deixa passar, coluna
		 * gerada não existe caminho. Tentar escrevê-la é erro, não silêncio.
		 */
		await expect(
			naClinica((tx) =>
				sql`
					insert into sales (client_id, gross_cents, discount_cents, net_cents, status,
					                   counts_as_revenue)
					values (${cliente}, 100, 0, 100, 'cancelled', true)
				`.execute(tx),
			),
		).rejects.toThrow(/counts_as_revenue/);
	});

	it("cancelar não apaga a venda: ela continua na lista, riscada", async () => {
		/**
		 * Apagar faria o fechamento de ontem mudar hoje. E a primeira pergunta
		 * de quem fecha o caixa é sempre "cadê aquela venda".
		 */
		const { vendas, motivo } = await naClinica(async (tx) => {
			const id = await vender(tx, [item()]);
			await cancelarVenda(tx, id, "cobrou errado");
			const { rows } = await sql<{ cancel_reason: string }>`
				select cancel_reason from sales where id = ${id}
			`.execute(tx);
			return { vendas: await lerVendas(tx, JANELA.de, JANELA.ate), motivo: rows[0]?.cancel_reason };
		});

		expect(vendas).toHaveLength(1);
		expect(vendas[0]?.status).toBe("cancelled");
		expect(motivo).toBe("cobrou errado");
	});

	it("cancelar duas vezes não é erro nem faz nada", async () => {
		const segunda = await naClinica(async (tx) => {
			const id = await vender(tx, [item()]);
			await cancelarVenda(tx, id, "motivo");
			return cancelarVenda(tx, id, "de novo");
		});
		expect(segunda).toBe(false);
	});

	it("desconto entra na receita como desconto, não some", async () => {
		const receita = await naClinica(async (tx) => {
			await vender(tx, [item({ descontoCents: 5000 })], 3000);
			return receitaDoPeriodo(tx, JANELA.de, JANELA.ate);
		});
		expect(receita.brutoCents).toBe(30000);
		expect(receita.descontoCents).toBe(8000);
		expect(receita.liquidoCents).toBe(22000);
	});
});

describe("importar histórico do Belle", () => {
	it("a situação crua é guardada junto da traduzida", async () => {
		/**
		 * A tradução é uma interpretação. Reconciliar histórico exige poder
		 * voltar ao que o outro sistema dizia.
		 */
		const linha = await naClinica(async (tx) => {
			const texto = "Plano - Aprovado, Plano - Suspenso";
			await gravarVenda(tx, {
				clientId: cliente,
				soldBy: null,
				soldAt: ONTEM,
				venda: calcular([item()]),
				status: situacaoImportada(texto),
				importedStatus: texto,
			});
			const { rows } = await sql<{ status: string; imported_status: string }>`
				select status, imported_status from sales
			`.execute(tx);
			return rows[0];
		});

		expect(linha?.status).toBe("suspended");
		expect(linha?.imported_status).toBe("Plano - Aprovado, Plano - Suspenso");
	});

	it("uma venda importada como suspensa não entra na receita", async () => {
		const receita = await naClinica(async (tx) => {
			await gravarVenda(tx, {
				clientId: cliente,
				soldBy: null,
				soldAt: ONTEM,
				venda: calcular([item()]),
				status: situacaoImportada("Serviço - Desmarcado"),
				importedStatus: "Serviço - Desmarcado",
			});
			return receitaDoPeriodo(tx, JANELA.de, JANELA.ate);
		});
		expect(receita.liquidoCents).toBe(0);
	});
});
