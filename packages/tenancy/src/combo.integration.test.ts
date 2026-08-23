import { type ItemDoCombo, validarCombo } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { criarCombo, lerVitrine, venderCombo } from "./combo-repo";
import { entradaDeEstoque, lerLotes } from "./estoque-repo";
import { lerSaldos } from "./pacote-repo";
import { ensureTemplate, provisionTenant } from "./provision";
import { receitaDoPeriodo } from "./venda-repo";

/**
 * Combos contra o banco.
 *
 * Dois critérios só o banco prova: **rascunho é invisível no caixa**, e a venda
 * é **uma transação** — venda, pacotes e baixa de estoque juntos, ou nada.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_combo";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let servico: string;
let produtoId: string;
let contador = 0;

const AGORA = new Date();
const JANELA = {
	de: new Date(AGORA.getTime() - 86400000),
	ate: new Date(AGORA.getTime() + 86400000),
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
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-combo', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-combo", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Radiofrequência', 60, 30000) returning id
		`.execute(tx);
		const p = await sql<{ id: string }>`
			insert into products (name, price_cents) values ('Sérum', 12000) returning id
		`.execute(tx);
		return { s: s.rows[0]?.id as string, p: p.rows[0]?.id as string };
	});
	servico = ids.s;
	produtoId = ids.p;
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
async function cliente(tx: any, nome: string): Promise<string> {
	contador += 1;
	const { rows } = await sql<{ id: string }>`
		insert into clients (name) values (${`${nome} ${contador}`}) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

const itens: ItemDoCombo[] = [
	{
		especie: "service",
		serviceId: "",
		productId: null,
		descricao: "Radiofrequência",
		quantidade: 5,
		tabelaCents: 30000,
	},
	{
		especie: "product",
		serviceId: null,
		productId: "",
		descricao: "Sérum",
		quantidade: 2,
		tabelaCents: 12000,
	},
];

function comboValido(
	situacao: "draft" | "active" | "retired" = "active",
	nome = "Verão",
	produto = produtoId,
) {
	const preenchidos = itens.map((i) =>
		i.especie === "service" ? { ...i, serviceId: servico } : { ...i, productId: produto },
	);
	const r = validarCombo({
		nome,
		/** Soma: 5 × 300 + 2 × 120 = R$ 1.740. */
		precoCents: 140000,
		validadeDias: 180,
		situacao,
		destaque: false,
		itens: preenchidos,
	});
	if (!r.ok) throw new Error(`recusado: ${JSON.stringify(r.recusas)}`);
	return r.combo;
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function abastecer(tx: any, quantidade: number) {
	contador += 1;
	await entradaDeEstoque(tx, {
		productId: produtoId,
		codigo: `L-${contador}`,
		venceEm: null,
		quantidade,
		custoUnitarioCents: 5000,
	});
}

describe("rascunho é invisível no caixa", () => {
	it("só combo ativo aparece na vitrine", async () => {
		/**
		 * A tela que esquecer o filtro vende um preço que ainda estava sendo
		 * pensado. Por isso é view, não `where` que cada consulta lembra.
		 */
		const { ativo, rascunho, aposentado, vitrine } = await naClinica(async (tx) => {
			const ativo = await criarCombo(tx, comboValido("active", "Ativo"));
			const rascunho = await criarCombo(tx, comboValido("draft", "Rascunho"));
			const aposentado = await criarCombo(tx, comboValido("retired", "Aposentado"));
			return { ativo, rascunho, aposentado, vitrine: await lerVitrine(tx) };
		});

		const ids = vitrine.map((v) => v.id);
		expect(ids).toContain(ativo);
		expect(ids).not.toContain(rascunho);
		expect(ids).not.toContain(aposentado);
	});

	it("a vitrine já traz a soma das partes e a economia", async () => {
		const v = await naClinica(async (tx) => {
			const id = await criarCombo(tx, comboValido("active", "Com economia"));
			return (await lerVitrine(tx)).find((x) => x.id === id);
		});
		expect(v?.somaDasPartesCents).toBe(174000);
		expect(v?.economiaCents).toBe(34000);
	});

	it("vender um rascunho é recusado, mesmo com o id na mão", async () => {
		/** Entre a tela carregar e o clique, alguém pode ter tirado do ar. */
		const r = await naClinica(async (tx) => {
			const id = await criarCombo(tx, comboValido("draft", "Escondido"));
			return venderCombo(tx, id, await cliente(tx, "Curiosa"), null, AGORA);
		});
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("nao_esta_a_venda");
	});
});

describe("vender um combo é uma transação", () => {
	it("venda, pacotes e baixa de estoque acontecem juntos", async () => {
		const resultado = await naClinica(async (tx) => {
			await abastecer(tx, 10);
			const id = await criarCombo(tx, comboValido("active", "Completo"));
			const c = await cliente(tx, "Comprou");
			const r = await venderCombo(tx, id, c, null, AGORA);
			if (!r.ok) throw new Error(r.mensagem);

			return {
				saldos: await lerSaldos(tx, c),
				receita: await receitaDoPeriodo(tx, JANELA.de, JANELA.ate),
				estoque: (await lerLotes(tx, produtoId)).reduce((s, l) => s + l.quantidade, 0),
				pacotes: r.pacotes.length,
			};
		});

		expect(resultado.pacotes).toBe(1);
		expect(resultado.saldos[0]?.sessionsTotal).toBe(5);
		expect(resultado.receita.liquidoCents).toBe(140000);
		expect(resultado.estoque).toBe(8);
	});

	it("sem estoque, nada é gravado", async () => {
		/**
		 * O critério em uma linha: metade de um combo vendido é pior que nenhum.
		 * A cliente pagaria e sairia sem o produto.
		 *
		 * O produto é próprio deste teste: os outros abastecem o compartilhado, e
		 * um teste que depende da ordem de execução não prova nada.
		 */
		const { r, vendas, pacotes } = await naClinica(async (tx) => {
			const semEstoque = await sql<{ id: string }>`
				insert into products (name, price_cents) values ('Creme sem estoque', 12000) returning id
			`.execute(tx);
			const id = await criarCombo(
				tx,
				comboValido("active", "Sem produto", semEstoque.rows[0]?.id as string),
			);
			const c = await cliente(tx, "Sem sorte");
			const r = await venderCombo(tx, id, c, null, AGORA);
			const { rows } = await sql<{ n: string }>`
				select count(*) as n from sales where client_id = ${c}
			`.execute(tx);
			return { r, vendas: Number(rows[0]?.n), pacotes: (await lerSaldos(tx, c)).length };
		});

		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("sem_estoque");
		expect(vendas).toBe(0);
		expect(pacotes).toBe(0);
	});

	it("o pacote nasce com a validade do combo", async () => {
		const vence = await naClinica(async (tx) => {
			await abastecer(tx, 10);
			const id = await criarCombo(tx, comboValido("active", "Com validade"));
			const c = await cliente(tx, "Validade");
			await venderCombo(tx, id, c, null, AGORA);
			return (await lerSaldos(tx, c))[0]?.expiresAt;
		});

		expect(vence).not.toBeNull();
		const dias = Math.round(((vence as Date).getTime() - AGORA.getTime()) / 86400000);
		expect(dias).toBeGreaterThanOrEqual(179);
		expect(dias).toBeLessThanOrEqual(181);
	});

	it("a venda aponta para o combo de onde veio", async () => {
		const bundleId = await naClinica(async (tx) => {
			await abastecer(tx, 10);
			const id = await criarCombo(tx, comboValido("active", "Rastreável"));
			const c = await cliente(tx, "Rastro");
			const r = await venderCombo(tx, id, c, null, AGORA);
			if (!r.ok) throw new Error(r.mensagem);
			const { rows } = await sql<{ bundle_id: string }>`
				select bundle_id from sales where id = ${r.saleId}
			`.execute(tx);
			return { gravado: rows[0]?.bundle_id, esperado: id };
		});
		expect(bundleId.gravado).toBe(bundleId.esperado);
	});

	it("a receita da venda é exatamente o preço do combo", async () => {
		/** A distribuição entre itens não pode criar nem sumir centavo. */
		const { receita, itens } = await naClinica(async (tx) => {
			await abastecer(tx, 10);
			const id = await criarCombo(tx, comboValido("active", "Centavos"));
			const c = await cliente(tx, "Centavo");
			const r = await venderCombo(tx, id, c, null, AGORA);
			if (!r.ok) throw new Error(r.mensagem);
			/**
			 * A soma é feita aqui e não em SQL de propósito: `check-receita.py`
			 * recusa somar dinheiro sobre a tabela crua, sem exceção. Uma regra
			 * absoluta vale mais que uma com carve-out para teste — o carve-out
			 * é por onde a próxima consulta errada entra.
			 */
			const { rows } = await sql<{ net_cents: string }>`
				select net_cents from sale_items where sale_id = ${r.saleId}
			`.execute(tx);
			const somaDosItens = rows.reduce((t, x) => t + Number(x.net_cents), 0);
			const venda = await sql<{ net_cents: string }>`
				select net_cents from sales where id = ${r.saleId}
			`.execute(tx);
			return { receita: Number(venda.rows[0]?.net_cents), itens: somaDosItens };
		});

		expect(receita).toBe(140000);
		expect(itens).toBe(140000);
	});

	it("o banco recusa item de combo sem alvo", async () => {
		await expect(
			naClinica(async (tx) => {
				const id = await criarCombo(tx, comboValido("draft", "Sem alvo"));
				await sql`
					insert into bundle_items (bundle_id, kind, quantity, list_cents)
					values (${id}, 'service', 1, 100)
				`.execute(tx);
			}),
		).rejects.toThrow(/bundle_items_um_alvo|bundle_items_alvo_bate/);
	});
});
