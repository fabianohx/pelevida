import type { ContaPrevista, Direcao, FechamentoDoDia, Lancamento, Metodo } from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil, deDataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * Contas a pagar e a receber contra o banco.
 *
 * A conciliação do dia lê **duas fontes independentes** — `daily_close`, que
 * soma o financeiro, e `sales_revenue`, que soma o caixa. Comparar duas somas
 * da mesma tabela não concilia nada; a graça é justamente elas terem sido
 * escritas por caminhos diferentes.
 */

export interface LancamentoParaGravar {
	direcao: Direcao;
	contraparte: string | null;
	saleId: string | null;
	clientId?: string | null;
	supplierId?: string | null;
	valorCents: number;
	taxaCents: number;
	venceEm: Date;
	metodo: Metodo | null;
	categoria: string | null;
	nota?: string | null;
}

export async function gravarLancamento(tx: TenantTx, l: LancamentoParaGravar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into financial_entries
			(direction, counterparty, client_id, supplier_id, sale_id, amount_cents, fee_cents,
			 due_on, method, category, note)
		values (${l.direcao}, ${l.contraparte}, ${l.clientId ?? null}, ${l.supplierId ?? null},
		        ${l.saleId}, ${l.valorCents}, ${l.taxaCents}, ${dataCivil(l.venceEm)}::date,
		        ${l.metodo}, ${l.categoria}, ${l.nota ?? null})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/**
 * Quita uma conta.
 *
 * `where settled_on is null`: quitar duas vezes com datas diferentes moveria a
 * entrada de um dia para outro no fechamento, e um fechamento fechado ontem
 * mudaria hoje.
 */
export async function quitar(tx: TenantTx, id: string, quando: Date): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update financial_entries set settled_on = ${dataCivil(quando)}::date
		where id = ${id} and settled_on is null
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export async function lerLancamentos(tx: TenantTx, de: Date, ate: Date): Promise<Lancamento[]> {
	const { rows } = await sql<{
		id: string;
		direction: Direcao;
		counterparty: string | null;
		sale_id: string | null;
		amount_cents: string;
		fee_cents: string;
		due_on: Date;
		settled_on: Date | null;
		method: Metodo | null;
		category: string | null;
	}>`
		select id, direction, counterparty, sale_id, amount_cents, fee_cents,
		       due_on, settled_on, method, category
		from financial_entries
		where due_on >= ${dataCivil(de)}::date and due_on <= ${dataCivil(ate)}::date
		order by due_on, created_at
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		direcao: r.direction,
		contraparte: r.counterparty,
		saleId: r.sale_id,
		valorCents: Number(r.amount_cents),
		taxaCents: Number(r.fee_cents),
		venceEm: deDataCivil(r.due_on) as Date,
		quitadoEm: deDataCivil(r.settled_on),
		metodo: r.method,
		categoria: r.category,
	}));
}

/**
 * O que está aberto, para a projeção e para a lista de pendências.
 *
 * A consulta usa o índice parcial `financial_entries_pendentes`: o conjunto
 * aberto é uma fração pequena de um histórico que só cresce, e sem o índice o
 * Postgres varreria anos de conta quitada para achar as trinta de hoje.
 */
export async function lerEmAberto(tx: TenantTx, ate: Date): Promise<ContaPrevista[]> {
	const { rows } = await sql<{
		direction: Direcao;
		amount_cents: string;
		fee_cents: string;
		due_on: Date;
	}>`
		select direction, amount_cents, fee_cents, due_on
		from financial_entries
		where settled_on is null and due_on <= ${dataCivil(ate)}::date
		order by due_on
	`.execute(tx);

	return rows.map((r) => ({
		direcao: r.direction,
		valorCents: Number(r.amount_cents),
		taxaCents: Number(r.fee_cents),
		venceEm: deDataCivil(r.due_on) as Date,
	}));
}

export async function lerFechamento(tx: TenantTx, dia: Date): Promise<FechamentoDoDia> {
	const { rows } = await sql<{
		recebido_bruto: string | null;
		taxas: string | null;
		recebido_liquido: string | null;
		pago: string | null;
		saldo: string | null;
	}>`
		select recebido_bruto, taxas, recebido_liquido, pago, saldo
		from daily_close where dia = ${dataCivil(dia)}::date
	`.execute(tx);

	const r = rows[0];
	return {
		dia,
		recebidoBrutoCents: Number(r?.recebido_bruto ?? 0),
		taxasCents: Number(r?.taxas ?? 0),
		recebidoLiquidoCents: Number(r?.recebido_liquido ?? 0),
		pagoCents: Number(r?.pago ?? 0),
		saldoCents: Number(r?.saldo ?? 0),
	};
}

/**
 * O lançamento a receber que uma venda gera.
 *
 * Nasce **quitado no dia** quando é dinheiro ou Pix, e em aberto quando é
 * cartão ou boleto: o dinheiro do cartão cai dias depois, e tratar os dois
 * igual faria a projeção mostrar um caixa que ainda não existe.
 */
export const DIAS_ATE_O_CARTAO_CAIR = 30;

export interface RecebivelDaVenda {
	saleId: string;
	clientId: string;
	liquidoCents: number;
	metodo: Metodo;
	/** Percentual da adquirente, quando é cartão. */
	percentualDoCartao?: number;
	quando: Date;
}

export async function gerarRecebivel(tx: TenantTx, r: RecebivelDaVenda): Promise<string> {
	const aVista = r.metodo === "cash" || r.metodo === "pix";
	const taxa =
		r.metodo === "card" && r.percentualDoCartao
			? Math.ceil((r.liquidoCents * r.percentualDoCartao) / 100)
			: 0;

	const vence = aVista ? r.quando : somarDias(r.quando, DIAS_ATE_O_CARTAO_CAIR);

	const id = await gravarLancamento(tx, {
		direcao: "receivable",
		contraparte: null,
		clientId: r.clientId,
		saleId: r.saleId,
		valorCents: r.liquidoCents,
		taxaCents: taxa,
		venceEm: vence,
		metodo: r.metodo,
		categoria: "Venda",
	});

	if (aVista) await quitar(tx, id, r.quando);
	return id;
}

function somarDias(d: Date, n: number): Date {
	const x = new Date(d);
	x.setUTCDate(x.getUTCDate() + n);
	return x;
}

/** O total líquido vendido no dia, para conciliar contra o financeiro. */
export async function vendasLiquidasDoDia(tx: TenantTx, dia: Date): Promise<number> {
	const inicio = new Date(`${dataCivil(dia)}T00:00:00Z`);
	const fim = somarDias(inicio, 1);

	const { rows } = await sql<{ total: string }>`
		select coalesce(sum(net_cents), 0) as total
		from sales_revenue
		where sold_at >= ${inicio} and sold_at < ${fim}
	`.execute(tx);
	return Number(rows[0]?.total ?? 0);
}
