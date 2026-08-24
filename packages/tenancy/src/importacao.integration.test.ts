import type { ResultadoDaSincronizacao } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	ClinicaNaoVaziaError,
	gravarImportacao,
	registrarImportacao,
	sincronizarImportacao,
	ultimaImportacao,
} from "./importacao-repo";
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
		await sql`delete from import_runs`.execute(tx);
	});
});

const DADOS = {
	atendimentos: [
		{
			dia: "2026-06-10",
			id: "a1",
			clienteCodigo: null,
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
			id: "a2",
			clienteCodigo: null,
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
			id: "v1",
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
			id: "v2",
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

/**
 * A importação que roda de novo.
 *
 * O critério é um: **rodar duas vezes tem que dar o mesmo banco da primeira**.
 * Tudo mais aqui é consequência disso — se a segunda rodada duplicasse, o motor
 * leria movimento onde não houve, e a clínica descobriria pelo Radar cheio de
 * gente que nunca voltou.
 */
const ESCOPO_TUDO = {
	clientes: true,
	profissionais: true,
	servicos: true,
	atendimentos: true,
	vendas: true,
};

/** `noUncheckedIndexedAccess` está ligado: índice de array é opcional. */
type VendaDoFixture = (typeof DADOS.vendas)[number];
const venda = (i: number) => DADOS.vendas[i] as VendaDoFixture;

async function contar() {
	return naClinica(async (tx) => {
		const { rows } = await sql<Record<string, string>>`
			select (select count(*) from clients) as clientes,
			       (select count(*) from services) as servicos,
			       (select count(*) from professionals) as profissionais,
			       (select count(*) from attendances) as atendimentos,
			       (select count(*) from sales) as vendas
		`.execute(tx);
		const r = rows[0] as Record<string, string>;
		return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)]));
	});
}

describe("sincronizar roda de novo sem duplicar", () => {
	it("a segunda rodada deixa o banco igual à primeira", async () => {
		const primeira = await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));
		const depoisDa1 = await contar();

		const segunda = await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));
		const depoisDa2 = await contar();

		expect(depoisDa2).toEqual(depoisDa1);
		expect(primeira.clientes.criados).toBe(2);
		expect(segunda.clientes.criados).toBe(0);
		expect(segunda.clientes.atualizados).toBe(2);
	});

	it("conta criados na primeira e atualizados na segunda, em cada objeto", async () => {
		const p = await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));
		const s = await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));

		for (const o of ["clientes", "servicos", "profissionais", "vendas"] as const) {
			expect(p[o].criados, `${o} criados na 1ª`).toBeGreaterThan(0);
			expect(s[o].criados, `${o} criados na 2ª`).toBe(0);
			expect(s[o].atualizados, `${o} atualizados na 2ª`).toBe(p[o].criados);
		}
	});

	/**
	 * O caso que a reimportação existe para resolver: a venda estava em aberto,
	 * foi paga, e a receita daqui tem que acompanhar.
	 */
	it("venda que virou receita passa a contar como receita", async () => {
		const emAberto = {
			...DADOS,
			vendas: [{ ...venda(1), situacao: "Serviço - Em Aberto", contaComoReceita: false }],
		};
		await naClinica((tx) => sincronizarImportacao(tx, emAberto, ESCOPO_TUDO));

		const paga = {
			...DADOS,
			vendas: [{ ...venda(1), situacao: "Serviço - Atendido", contaComoReceita: true }],
		};
		await naClinica((tx) => sincronizarImportacao(tx, paga, ESCOPO_TUDO));

		const { rows } = await naClinica((tx) =>
			sql<{ status: string; n: string }>`
				select status, count(*) as n from sales group by status
			`.execute(tx),
		);
		expect(rows).toEqual([{ status: "confirmed", n: "1" }]);
	});

	/** O nome mais novo do Belle é o que a clínica reconhece. */
	it("nome corrigido no sistema antigo chega aqui", async () => {
		await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));

		const corrigido = {
			...DADOS,
			atendimentos: DADOS.atendimentos.map((a) => ({ ...a, cliente: "MARINA SOUZA MELO" })),
		};
		await naClinica((tx) => sincronizarImportacao(tx, corrigido, ESCOPO_TUDO));

		const { rows } = await naClinica((tx) =>
			sql<{ name: string }>`select name from clients order by name`.execute(tx),
		);
		expect(rows.map((r) => r.name)).toContain("MARINA SOUZA MELO");
		expect(await contar()).toMatchObject({ clientes: 2 });
	});

	/**
	 * O Belle exporta a coluna vazia às vezes. Deixar o valor novo sobrescrever
	 * apagaria o telefone que veio na importação passada.
	 */
	it("coluna vazia não apaga o que já tinha", async () => {
		await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));

		const semTelefone = {
			...DADOS,
			atendimentos: DADOS.atendimentos.map((a) => ({ ...a, telefone: null })),
		};
		await naClinica((tx) => sincronizarImportacao(tx, semTelefone, ESCOPO_TUDO));

		const { rows } = await naClinica((tx) =>
			sql<{ phone_e164: string | null }>`
				select phone_e164 from clients where name like 'MARINA%'
			`.execute(tx),
		);
		expect(rows[0]?.phone_e164).not.toBeNull();
	});

	/**
	 * Sem o identificador do Belle não dá para reencontrar a linha, e inserir
	 * mesmo assim duplicaria toda vez. Fica de fora, contada — a contagem é o
	 * que faz a clínica perceber que exportou o relatório antigo.
	 */
	it("linha sem identificador é contada, não duplicada", async () => {
		const semId = { ...DADOS, vendas: DADOS.vendas.map((v) => ({ ...v, id: null })) };

		const p = await naClinica((tx) => sincronizarImportacao(tx, semId, ESCOPO_TUDO));
		await naClinica((tx) => sincronizarImportacao(tx, semId, ESCOPO_TUDO));

		expect(p.vendas.ignorados).toBe(2);
		expect(await contar()).toMatchObject({ vendas: 0 });
	});
});

describe("o escopo decide o que entra", () => {
	it("só clientes não traz atendimento nem venda", async () => {
		await naClinica((tx) =>
			sincronizarImportacao(tx, DADOS, { ...ESCOPO_TUDO, atendimentos: false, vendas: false }),
		);
		expect(await contar()).toMatchObject({ clientes: 2, atendimentos: 0, vendas: 0 });
	});

	/**
	 * Trazer só vendas na semana seguinte tem que encontrar as clientes que
	 * vieram na semana passada. Sem isso, "só vendas" descartaria tudo por falta
	 * de dono — e o placar diria "0 novas" como se estivesse tudo em ordem.
	 */
	it("uma rodada só de vendas encontra as clientes da rodada anterior", async () => {
		await naClinica((tx) =>
			sincronizarImportacao(tx, DADOS, { ...ESCOPO_TUDO, atendimentos: false, vendas: false }),
		);
		const r = await naClinica((tx) =>
			sincronizarImportacao(tx, DADOS, {
				clientes: false,
				profissionais: false,
				servicos: false,
				atendimentos: false,
				vendas: true,
			}),
		);
		expect(r.vendas.criados).toBe(2);
		expect(r.vendas.ignorados).toBe(0);
	});
});

describe("adoção de quem já estava aqui", () => {
	/**
	 * O único momento em que a importação encosta numa linha que não foi ela que
	 * criou. Por CPF, que é único e não erra.
	 */
	it("cliente cadastrada à mão com o mesmo CPF é adotada, não duplicada", async () => {
		await naClinica((tx) =>
			sql`insert into clients (name, cpf) values ('Marina S.', '11122233344')`.execute(tx),
		);

		const comCpf = {
			...DADOS,
			vendas: [{ ...venda(0), cpf: "11122233344" }],
		};
		const r = await naClinica((tx) => sincronizarImportacao(tx, comCpf, ESCOPO_TUDO));

		expect(r.clientes.adotados).toBe(1);
		/** Uma só: a que já estava aqui virou a do Belle, em vez de ganhar uma irmã. */
		expect(await contar()).toMatchObject({ clientes: 1 });

		/** E passa a ter origem, para a próxima rodada encontrá-la pelo caminho normal. */
		const { rows } = await naClinica((tx) =>
			sql<{ source: string | null; external_id: string | null }>`
				select source, external_id from clients
			`.execute(tx),
		);
		expect(rows[0]).toEqual({ source: "belle", external_id: "c:1" });
	});

	/** Adotada uma vez, encontrada pelo número dali em diante. */
	it("a segunda rodada não adota de novo", async () => {
		await naClinica((tx) =>
			sql`insert into clients (name, cpf) values ('Marina S.', '11122233344')`.execute(tx),
		);
		const comCpf = { ...DADOS, vendas: [{ ...venda(0), cpf: "11122233344" }] };

		await naClinica((tx) => sincronizarImportacao(tx, comCpf, ESCOPO_TUDO));
		const s = await naClinica((tx) => sincronizarImportacao(tx, comCpf, ESCOPO_TUDO));

		expect(s.clientes.adotados).toBe(0);
		expect(s.clientes.atualizados).toBe(1);
		expect(await contar()).toMatchObject({ clientes: 1 });
	});

	/**
	 * Por nome **não**. Duas Marias Silva é o caso comum, e um casamento errado
	 * funde duas fichas — inclusive prontuário — sem jeito bom de desfazer.
	 */
	it("mesmo nome sem CPF não é adotado", async () => {
		await naClinica((tx) => sql`insert into clients (name) values ('MARINA SOUZA')`.execute(tx));
		const r = await naClinica((tx) => sincronizarImportacao(tx, DADOS, ESCOPO_TUDO));

		expect(r.clientes.adotados).toBe(0);
		expect(await contar()).toMatchObject({ clientes: 3 });
	});
});

describe("CPF repetido na origem", () => {
	/**
	 * O Belle tem a mesma pessoa cadastrada duas vezes com códigos diferentes — é
	 * o caso comum num sistema com anos de uso. `clients.cpf` é único aqui, então
	 * sem tratamento a segunda ficha derruba a importação inteira.
	 *
	 * As duas entram, porque cada uma carrega uma parte do histórico. Só a
	 * primeira leva o documento.
	 */
	it("as duas fichas entram, só uma com o CPF", async () => {
		const doisCodigosMesmoCpf = {
			...DADOS,
			atendimentos: [],
			vendas: [
				{ ...venda(0), id: "v9", clienteCodigo: "90", cpf: "55566677788" },
				{ ...venda(0), id: "v10", clienteCodigo: "91", cpf: "55566677788" },
			],
		};
		const r = await naClinica((tx) => sincronizarImportacao(tx, doisCodigosMesmoCpf, ESCOPO_TUDO));

		expect(r.clientes.criados).toBe(2);
		expect(r.clientes.cpfRepetido).toBe(1);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from clients where cpf is not null`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	/**
	 * A ordem entre desduplicar CPF e adotar. Uma ficha cadastrada à mão é o
	 * **alvo** da adoção; contá-la como dona do CPF faz o documento ser removido
	 * antes de a adoção acontecer, e aí ela fica órfã com uma nova ao lado.
	 *
	 * Foi exatamente o que quebrou quando a desduplicação entrou, e é por isso
	 * que este teste existe em vez de um comentário.
	 */
	it("a ficha cadastrada à mão ainda é adotada, e não vira dona do CPF antes da hora", async () => {
		await naClinica((tx) =>
			sql`insert into clients (name, cpf) values ('Alguém', '55566677788')`.execute(tx),
		);

		const r = await naClinica((tx) =>
			sincronizarImportacao(
				tx,
				{
					...DADOS,
					atendimentos: [],
					vendas: [{ ...venda(0), id: "v9", clienteCodigo: "90", cpf: "55566677788" }],
				},
				ESCOPO_TUDO,
			),
		);

		expect(r.clientes.adotados).toBe(1);
		expect(r.clientes.cpfRepetido).toBe(0);
		expect(await contar()).toMatchObject({ clientes: 1 });
	});
});

describe("o histórico da importação", () => {
	it("guarda o placar e o escopo, e a tela acha a última", async () => {
		await naClinica(async (tx) => {
			const r = await sincronizarImportacao(tx, DADOS, ESCOPO_TUDO);
			await registrarImportacao(tx, { escopo: ESCOPO_TUDO, desfecho: "ok", contagens: r });
		});

		const u = await naClinica((tx) => ultimaImportacao(tx));
		expect(u?.desfecho).toBe("ok");
		expect(u?.escopo).toMatchObject({ clientes: true, vendas: true });
		expect((u?.contagens as ResultadoDaSincronizacao | undefined)?.clientes.criados).toBe(2);
	});

	/**
	 * Na mesma transação da importação. Um registro que sobrevive a uma
	 * importação desfeita diria que a clínica tem clientes que ela não tem — e é
	 * o tipo de mentira que só se descobre procurando por que os números não
	 * batem.
	 */
	it("importação desfeita não deixa registro para trás", async () => {
		await expect(
			naClinica(async (tx) => {
				const r = await sincronizarImportacao(tx, DADOS, ESCOPO_TUDO);
				await registrarImportacao(tx, { escopo: ESCOPO_TUDO, desfecho: "ok", contagens: r });
				throw new Error("aborta");
			}),
		).rejects.toThrow("aborta");

		expect(await naClinica((tx) => ultimaImportacao(tx))).toBeNull();
		expect(await contar()).toMatchObject({ clientes: 0 });
	});

	it("sem nenhuma rodada, a tela não quebra", async () => {
		expect(await naClinica((tx) => ultimaImportacao(tx))).toBeNull();
	});
});

describe("chave repetida dentro da mesma planilha", () => {
	/**
	 * O Belle lista a mesma venda uma vez por item, então dois `ID Venda` iguais
	 * chegam na mesma rodada. Num `insert` em lote isso é
	 * `ON CONFLICT DO UPDATE command cannot affect row a second time`, e o
	 * Postgres recusa o statement **inteiro** — a importação toda cai.
	 *
	 * Só o dado real achou isto: o corpo de regressão não tinha ID repetido.
	 */
	it("duas linhas com o mesmo id não derrubam a importação", async () => {
		const repetida = {
			...DADOS,
			atendimentos: [],
			vendas: [
				{ ...venda(0), id: "v-igual", liquidoCents: 10_000 },
				{ ...venda(0), id: "v-igual", liquidoCents: 90_000 },
			],
		};
		const r = await naClinica((tx) => sincronizarImportacao(tx, repetida, ESCOPO_TUDO));

		expect(r.vendas.criados).toBe(1);
		expect(await contar()).toMatchObject({ vendas: 1 });
	});

	/** O último ganha — a mesma regra que a versão linha-a-linha tinha por acidente. */
	it("o último valor é o que fica", async () => {
		const repetida = {
			...DADOS,
			atendimentos: [],
			vendas: [
				{ ...venda(0), id: "v-igual", liquidoCents: 10_000 },
				{ ...venda(0), id: "v-igual", liquidoCents: 90_000 },
			],
		};
		await naClinica((tx) => sincronizarImportacao(tx, repetida, ESCOPO_TUDO));

		const { rows } = await naClinica((tx) =>
			sql<{ net_cents: string }>`select net_cents from sales`.execute(tx),
		);
		expect(Number(rows[0]?.net_cents)).toBe(90_000);
	});
});
