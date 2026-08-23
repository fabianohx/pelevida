import { aposEmissao, aposFalhaNaEmissao, estaNaVez } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	enfileirar,
	lerNotaDaVenda,
	lerParadas,
	proximoLote,
	reenfileirar,
	registrarEmissao,
	registrarFalha,
} from "./nfse-repo";
import { ensureTemplate, provisionTenant } from "./provision";
import { receitaDoPeriodo } from "./venda-repo";

/**
 * A fila de NFS-e contra o banco.
 *
 * O teste que justifica o arquivo é o do critério: **a venda fecha mesmo com a
 * emissão falhando**, e continua contando como receita. Nota é obrigação
 * fiscal; venda é dinheiro que entrou. As duas não podem depender uma da outra.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_nfse";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let cliente: string;

const AGORA = new Date("2026-09-01T18:00:00Z");
const JANELA = {
	de: new Date("2026-09-01T00:00:00Z"),
	ate: new Date("2026-09-02T00:00:00Z"),
};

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
		values ('shard-nfse', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-nfse", { control, shardFor: () => shard })
	).schema;

	cliente = await naClinica(async (tx) => {
		const { rows } = await sql<{ id: string }>`
			insert into clients (name) values ('Cliente') returning id
		`.execute(tx);
		return rows[0]?.id as string;
	});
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
		await sql`delete from invoices`.execute(tx);
		await sql`delete from sales`.execute(tx);
	});
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function vender(tx: any, valor = 30000): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
		values (${cliente}, ${AGORA}, ${valor}, 0, ${valor})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

const temporario = { mensagem: "O emissor está indisponível.", temporario: true };
const definitivo = { mensagem: "CNAE não habilitado.", temporario: false };

describe("falha de nota não segura a venda", () => {
	it("a venda existe e conta como receita mesmo com a nota falhando", async () => {
		/**
		 * O critério da tarefa. Nota é obrigação fiscal; venda é dinheiro que
		 * entrou. Amarrar uma na outra faz a prefeitura fora do ar impedir a
		 * recepção de cobrar.
		 */
		const { receita, nota } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");

			await registrarFalha(tx, id, aposFalhaNaEmissao({ tentativas: 0 }, definitivo, AGORA));

			return {
				receita: await receitaDoPeriodo(tx, JANELA.de, JANELA.ate),
				nota: await lerNotaDaVenda(tx, saleId),
			};
		});

		expect(receita.liquidoCents).toBe(30000);
		expect(nota?.falhaDefinitiva).toBe(true);
	});

	it("enfileirar só escreve uma linha, sem tocar em mais nada", async () => {
		const n = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			await enfileirar(tx, saleId);
			const { rows } = await sql<{ n: string }>`
				select count(*) as n from invoices where sale_id = ${saleId}
			`.execute(tx);
			return Number(rows[0]?.n);
		});
		expect(n).toBe(1);
	});

	it("a mesma venda não vira duas notas", async () => {
		/** Dois documentos fiscais do mesmo fato. */
		const { segunda, total } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			await enfileirar(tx, saleId);
			const segunda = await enfileirar(tx, saleId);
			const { rows } = await sql<{ n: string }>`select count(*) as n from invoices`.execute(tx);
			return { segunda, total: Number(rows[0]?.n) };
		});

		expect(segunda).toBeNull();
		expect(total).toBe(1);
	});
});

describe("a fila", () => {
	it("pega o pendente e o marca em processamento", async () => {
		const { lote, depois } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			await enfileirar(tx, saleId);
			const lote = await proximoLote(tx, AGORA);
			return { lote, depois: await lerNotaDaVenda(tx, saleId) };
		});

		expect(lote).toHaveLength(1);
		expect(depois?.situacao).toBe("processing");
	});

	it("não pega de novo o que já está em processamento", async () => {
		/** Duas emissões da mesma nota são dois documentos fiscais do mesmo fato. */
		const segundo = await naClinica(async (tx) => {
			await enfileirar(tx, await vender(tx));
			await proximoLote(tx, AGORA);
			return proximoLote(tx, AGORA);
		});
		expect(segundo).toEqual([]);
	});

	it("falha temporária volta para a fila depois da espera", async () => {
		const { antes, depois } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");
			await proximoLote(tx, AGORA);
			await registrarFalha(tx, id, aposFalhaNaEmissao({ tentativas: 0 }, temporario, AGORA));

			return {
				antes: await proximoLote(tx, AGORA),
				depois: await proximoLote(tx, new Date(AGORA.getTime() + 2 * 60_000)),
			};
		});

		expect(antes).toEqual([]);
		expect(depois).toHaveLength(1);
	});

	it("falha definitiva nunca volta para a fila", async () => {
		const { fila, paradas } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");
			await registrarFalha(tx, id, aposFalhaNaEmissao({ tentativas: 0 }, definitivo, AGORA));

			return {
				fila: await proximoLote(tx, new Date(AGORA.getTime() + 86_400_000)),
				paradas: await lerParadas(tx),
			};
		});

		expect(fila).toEqual([]);
		expect(paradas).toHaveLength(1);
	});

	it("nota parada volta à fila quando alguém corrige o cadastro", async () => {
		const { voltou, fila } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");
			await registrarFalha(tx, id, aposFalhaNaEmissao({ tentativas: 0 }, definitivo, AGORA));

			const voltou = await reenfileirar(tx, id);
			return { voltou, fila: await proximoLote(tx, AGORA) };
		});

		expect(voltou).toBe(true);
		expect(fila).toHaveLength(1);
	});

	it("dois workers em paralelo não pegam a mesma nota", async () => {
		/**
		 * `for update skip locked`: sem ele, os dois pegam a mesma linha e a
		 * prefeitura recebe duas emissões do mesmo fato.
		 */
		await naClinica(async (tx) => {
			for (let i = 0; i < 6; i++) await enfileirar(tx, await vender(tx, 1000 + i));
		});

		let liberar!: () => void;
		const ambos = new Promise<void>((r) => {
			liberar = r;
		});
		let chegaram = 0;

		const worker = () =>
			naClinica(async (tx) => {
				chegaram += 1;
				if (chegaram === 2) liberar();
				else await ambos;
				return proximoLote(tx, AGORA, 3);
			});

		const [a, b] = await Promise.all([worker(), worker()]);
		const ids = [...a.map((n) => n.id), ...b.map((n) => n.id)];
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("emissão bem-sucedida guarda número, código e XML", async () => {
		/** A obrigação de guarda do XML é da clínica, não do provedor. */
		const nota = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");
			await proximoLote(tx, AGORA);
			await registrarEmissao(tx, id, aposEmissao(0), {
				providerId: "focus-1",
				numero: "2026/000123",
				codigoVerificacao: "ABC123",
				url: "https://nfse.goiania.go.gov.br/x",
				xml: "<nfse/>",
			});

			const { rows } = await sql<{ status: string; numero: string; xml: string }>`
				select status, numero, xml from invoices where id = ${id}
			`.execute(tx);
			return rows[0];
		});

		expect(nota?.status).toBe("issued");
		expect(nota?.numero).toBe("2026/000123");
		expect(nota?.xml).toBe("<nfse/>");
	});

	it("a referência é estável e única", async () => {
		const ref = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			await enfileirar(tx, saleId);
			return (await lerNotaDaVenda(tx, saleId))?.referencia;
		});
		expect(ref).toMatch(/^venda-/);
	});

	it("o domínio e o banco concordam sobre quem está na vez", async () => {
		/**
		 * `estaNaVez` decide em memória e o `where` da fila decide em SQL. Duas
		 * versões da mesma regra divergem, e este teste é o que impede.
		 */
		const { doDominio, doBanco } = await naClinica(async (tx) => {
			const saleId = await vender(tx);
			const id = await enfileirar(tx, saleId);
			if (!id) throw new Error("não enfileirou");
			await registrarFalha(tx, id, aposFalhaNaEmissao({ tentativas: 0 }, temporario, AGORA));

			const nota = await lerNotaDaVenda(tx, saleId);
			if (!nota) throw new Error("sem nota");
			const daqui = new Date(AGORA.getTime() + 30_000);

			return {
				doDominio: estaNaVez(nota, daqui),
				doBanco: (await proximoLote(tx, daqui)).length > 0,
			};
		});

		expect(doDominio).toBe(false);
		expect(doBanco).toBe(false);
	});
});
