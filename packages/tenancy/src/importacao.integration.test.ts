import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ClinicaNaoVaziaError, gravarImportacao } from "./importacao-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * A gravação da importação do Belle.
 *
 * O critério que justifica o arquivo é o último: **uma importação que falha é
 * recuperada derrubando o schema e provisionando de novo**. Aqui isso é
 * verificado, não prometido — a transação volta sozinha, e o schema derrubado
 * volta a provisionar limpo.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_import";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;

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
		values ('shard-import', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = await provisionar();
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

async function provisionar(): Promise<string> {
	const p = await provisionTenant({ name: "Clínica" }, "shard-import", {
		control,
		shardFor: () => shard,
	});
	return p.schema;
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

beforeEach(async () => {
	await naClinica(async (tx) => {
		await sql`delete from attendances`.execute(tx);
		await sql`delete from sales`.execute(tx);
		await sql`delete from clients`.execute(tx);
		await sql`delete from services`.execute(tx);
		await sql`delete from professionals`.execute(tx);
	});
});

const DADOS = {
	atendimentos: [
		{
			dia: "2026-06-10",
			hora: "09:00",
			cliente: "MARINA SOUZA",
			chave: "MARINA SOUZA",
			servico: "Botox",
			profissional: "Ludmilla",
			status: "Atendido",
			telefone: "(61)99166-9923",
		},
		{
			dia: "2026-06-20",
			hora: "10:00",
			cliente: "MARINA SOUZA",
			chave: "MARINA SOUZA",
			servico: "Limpeza",
			profissional: "Ludmilla",
			status: "Desmarcado",
			telefone: "(61)99166-9923",
		},
	],
	vendas: [
		{
			dia: "2026-06-10",
			clienteCodigo: "1",
			cliente: "MARINA SOUZA",
			chave: "MARINA SOUZA",
			cpf: null,
			responsavel: "Ludmilla",
			servicos: ["Botox"],
			situacao: "Serviço - Atendido",
			contaComoReceita: true,
			brutoCents: 100_000,
			descontoCents: 10_000,
			liquidoCents: 90_000,
		},
		{
			dia: "2026-06-11",
			clienteCodigo: "2",
			cliente: "BIA LIMA",
			chave: "BIA LIMA",
			cpf: null,
			responsavel: null,
			servicos: ["Limpeza"],
			situacao: "Serviço - Cancelado",
			contaComoReceita: false,
			brutoCents: 50_000,
			descontoCents: 0,
			liquidoCents: 50_000,
		},
	],
	relatorio: {
		clientes: 2,
		servicos: 2,
		profissionais: 1,
		atendimentos: 2,
		vendas: 2,
		vendasForaDaReceita: 1,
		linhasIgnoradas: 3,
		receitaCents: 90_000,
		classificacoes: [
			{ nome: "Botox", privacidade: "sensitive" as const, motivo: "termo sensível" },
			{ nome: "Limpeza", privacidade: "public" as const, motivo: null },
		],
		naoCasados: [],
	},
};

describe("a importação grava o que veio", () => {
	it("cria clientes, serviços e profissionais", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		const contagem = await naClinica(async (tx) => {
			const { rows } = await sql<{ clientes: string; servicos: string; profissionais: string }>`
				select (select count(*) from clients) as clientes,
				       (select count(*) from services) as servicos,
				       (select count(*) from professionals) as profissionais
			`.execute(tx);
			return {
				clientes: Number(rows[0]?.clientes),
				servicos: Number(rows[0]?.servicos),
				profissionais: Number(rows[0]?.profissionais),
			};
		});

		expect(contagem).toEqual({ clientes: 2, servicos: 2, profissionais: 1 });
	});

	/** A classificação automática vai para o banco, não só para o relatório. */
	it("o serviço sensível entra marcado como sensível", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		const { rows } = await naClinica((tx) =>
			sql<{ name: string; privacy_class: string }>`
				select name, privacy_class from services order by name
			`.execute(tx),
		);

		expect(rows).toEqual([
			{ name: "Botox", privacy_class: "sensitive" },
			{ name: "Limpeza", privacy_class: "public" },
		]);
	});

	/** Desmarcado é falta, não visita. Importar como visita inventaria movimento. */
	it("só o atendido vira atendimento", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from attendances`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	/**
	 * A régua de receita é a mesma do resto do sistema: a coluna gerada
	 * `counts_as_revenue` decide, e a cancelada entra como cancelada.
	 */
	it("a venda cancelada entra e fica fora da receita", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		/**
		 * Duas consultas, não uma: a régua do CI é por consulta, e somar dinheiro
		 * na mesma que lê `sales` cru é exatamente o padrão que ela existe para
		 * pegar. Uma regra absoluta vale mais que uma com carve-out.
		 */
		const receita = await naClinica((tx) =>
			sql<{ total: string }>`
				select coalesce(sum(net_cents), 0) as total from sales_revenue
			`.execute(tx),
		);
		const todas = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from sales`.execute(tx),
		);

		expect(Number(todas.rows[0]?.n)).toBe(2);
		expect(Number(receita.rows[0]?.total)).toBe(90_000);
	});

	it("o telefone vem junto da cliente", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		const { rows } = await naClinica((tx) =>
			sql<{ phone_e164: string | null }>`
				select phone_e164 from clients where name = 'MARINA SOUZA'
			`.execute(tx),
		);
		expect(rows[0]?.phone_e164).toBe("(61)99166-9923");
	});
});

describe("importar por cima é recusado", () => {
	/**
	 * Uma segunda rodada sobre dados existentes duplicaria o histórico, e
	 * histórico duplicado é indistinguível de cliente que voltou — o motor leria
	 * movimento onde não houve.
	 */
	it("recusa quando já existe cliente", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));

		await expect(naClinica((tx) => gravarImportacao(tx, DADOS))).rejects.toBeInstanceOf(
			ClinicaNaoVaziaError,
		);
	});
});

describe("a importação que falha não deixa metade", () => {
	/**
	 * O critério. A transação volta sozinha: nem cliente, nem serviço, nem
	 * atendimento. Uma importação pela metade parece que deu certo, e é o pior
	 * estado possível.
	 */
	it("nada entra quando a gravação estoura no meio", async () => {
		const quebrado = {
			...DADOS,
			vendas: [
				...DADOS.vendas,
				{
					...(DADOS.vendas[0] as (typeof DADOS.vendas)[number]),
					/** `sold_at` inválido: o banco recusa e a transação inteira volta. */
					dia: "não-é-data",
				},
			],
		};

		await expect(naClinica((tx) => gravarImportacao(tx, quebrado))).rejects.toThrow();

		const { rows } = await naClinica((tx) =>
			sql<{ clientes: string; servicos: string }>`
				select (select count(*) from clients) as clientes,
				       (select count(*) from services) as servicos
			`.execute(tx),
		);
		expect(Number(rows[0]?.clientes)).toBe(0);
		expect(Number(rows[0]?.servicos)).toBe(0);
	});

	/**
	 * E quando nem isso basta: derrubar o schema e provisionar de novo devolve
	 * uma clínica limpa e importável. É o procedimento de recuperação, e ele é
	 * testado em vez de documentado.
	 */
	it("derrubar o schema e provisionar de novo devolve uma clínica importável", async () => {
		await naClinica((tx) => gravarImportacao(tx, DADOS));
		const sujo = clinica;

		await sql`drop schema ${sql.id(sujo)} cascade`.execute(shard);
		await sql`delete from tenants where schema_name = ${sujo}`.execute(control);

		clinica = await provisionar();
		expect(clinica).not.toBe(sujo);

		await naClinica((tx) => gravarImportacao(tx, DADOS));
		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from clients`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(2);
	});
});
