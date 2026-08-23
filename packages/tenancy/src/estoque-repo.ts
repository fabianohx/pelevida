import type { BaixaPlanejada, Lote, LoteMedido } from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil, deDataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * Estoque contra o banco.
 *
 * O saldo vem de `stock_balances`, a view que soma os movimentos. Pela terceira
 * vez no sistema, e pelo mesmo motivo: número de dinheiro ou de quantidade
 * guardado à mão diverge no primeiro caminho novo que esquecer de atualizá-lo.
 *
 * `baixar` trava os lotes antes de conferir. Sem o cadeado, duas vendas do
 * último frasco passam as duas e o estoque fica negativo — que é a clínica
 * prometendo um produto que não tem.
 */

export interface LoteParaCriar {
	productId: string;
	codigo: string;
	venceEm: Date | null;
	quantidade: number;
	custoUnitarioCents: number | null;
}

export async function entradaDeEstoque(tx: TenantTx, l: LoteParaCriar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into stock_lots (product_id, lot_code, expires_on, unit_cost_cents)
		values (${l.productId}, ${l.codigo}, ${dataCivil(l.venceEm)}::date, ${l.custoUnitarioCents})
		on conflict (product_id, lot_code) do update set
			expires_on = coalesce(excluded.expires_on, stock_lots.expires_on),
			unit_cost_cents = coalesce(excluded.unit_cost_cents, stock_lots.unit_cost_cents)
		returning id
	`.execute(tx);

	const lotId = rows[0]?.id as string;
	await sql`
		insert into stock_movements (lot_id, kind, qty) values (${lotId}, 'purchase', ${l.quantidade})
	`.execute(tx);
	return lotId;
}

/**
 * Só o que a régua de atenção lê.
 *
 * `lerLotes` traz oito colunas e converte data por linha, e o trilho descarta
 * cinco delas para produzir um inteiro — em toda navegação. Aqui vão três
 * colunas e nenhuma conversão de texto.
 */
export async function lerMedidasDosLotes(tx: TenantTx): Promise<LoteMedido[]> {
	const { rows } = await sql<{
		expires_on: Date | null;
		qty_on_hand: string;
		minimum_qty: string;
	}>`
		select expires_on, qty_on_hand, minimum_qty from stock_balances
	`.execute(tx);

	return rows.map((r) => ({
		venceEm: deDataCivil(r.expires_on),
		quantidade: Number(r.qty_on_hand),
		minimo: Number(r.minimum_qty),
	}));
}

export async function lerLotes(tx: TenantTx, productId?: string): Promise<Lote[]> {
	const { rows } = await sql<{
		id: string;
		product_id: string;
		product_name: string;
		lot_code: string;
		expires_on: Date | null;
		qty_on_hand: string;
		minimum_qty: string;
		unit_cost_cents: string | null;
	}>`
		select id, product_id, product_name, lot_code, expires_on, qty_on_hand,
		       minimum_qty, unit_cost_cents
		from stock_balances
		where ${productId ? sql`product_id = ${productId}` : sql`true`}
		order by product_name, expires_on nulls last, lot_code
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		productId: r.product_id,
		produto: r.product_name,
		codigo: r.lot_code,
		venceEm: deDataCivil(r.expires_on),
		quantidade: Number(r.qty_on_hand),
		minimo: Number(r.minimum_qty),
		custoUnitarioCents: r.unit_cost_cents === null ? null : Number(r.unit_cost_cents),
	}));
}

export type OrigemDaBaixa = { atendimento: string } | { venda: string } | { ajuste: string };

export type ResultadoDaBaixaNoBanco =
	| { baixou: true }
	| { baixou: false; motivo: "sem_estoque"; lotId: string; disponivel: number };

/**
 * Aplica as baixas planejadas.
 *
 * **`for update` em todos os lotes primeiro, na ordem do id.** Ordem fixa
 * porque duas baixas que travam os mesmos dois lotes em ordens diferentes se
 * travam em círculo, e um deadlock no caixa é uma venda que não fecha na
 * frente da cliente.
 */
export async function baixar(
	tx: TenantTx,
	baixas: readonly BaixaPlanejada[],
	origem: OrigemDaBaixa,
): Promise<ResultadoDaBaixaNoBanco> {
	if (baixas.length === 0) return { baixou: true };

	const ids = [...baixas.map((b) => b.lotId)].sort();
	await sql`select id from stock_lots where id = any(${ids}::uuid[]) order by id for update`.execute(
		tx,
	);

	for (const b of baixas) {
		const { rows } = await sql<{ saldo: string }>`
			select coalesce(sum(qty), 0) as saldo from stock_movements where lot_id = ${b.lotId}
		`.execute(tx);
		const saldo = Number(rows[0]?.saldo ?? 0);
		if (saldo < b.quantidade) {
			return { baixou: false, motivo: "sem_estoque", lotId: b.lotId, disponivel: saldo };
		}
	}

	for (const b of baixas) {
		await sql`
			insert into stock_movements (lot_id, kind, qty, attendance_id, sale_id, note)
			values (${b.lotId}, 'consumption', ${-b.quantidade},
			        ${"atendimento" in origem ? origem.atendimento : null},
			        ${"venda" in origem ? origem.venda : null},
			        ${"ajuste" in origem ? origem.ajuste : null})
		`.execute(tx);
	}

	return { baixou: true };
}

/**
 * Ajuste manual, com nota obrigatória.
 *
 * É o único movimento que pode ir para os dois lados, e por isso é o único que
 * exige explicação: contagem que sobe sem motivo é a forma normal de um furo
 * de estoque desaparecer.
 */
export async function ajustar(
	tx: TenantTx,
	lotId: string,
	quantidade: number,
	nota: string,
): Promise<void> {
	await sql`
		insert into stock_movements (lot_id, kind, qty, note)
		values (${lotId}, 'adjustment', ${quantidade}, ${nota})
	`.execute(tx);
}

export interface ProdutoDoCadastro {
	id: string;
	nome: string;
	minimo: number;
	precoCents: number;
}

/**
 * O cadastro de produtos, com ou sem lote.
 *
 * Ler produto a partir de `stock_balances` só acharia quem já tem lote — e
 * quem já tem lote é justamente quem não precisa da primeira importação.
 */
export async function lerProdutos(tx: TenantTx): Promise<ProdutoDoCadastro[]> {
	const { rows } = await sql<{
		id: string;
		name: string;
		minimum_qty: string;
		price_cents: string;
	}>`
		select id, name, minimum_qty, price_cents from products order by name
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.name,
		minimo: Number(r.minimum_qty),
		precoCents: Number(r.price_cents),
	}));
}
