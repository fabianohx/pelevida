import type { SituacaoDaVenda, VendaCalculada } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Venda contra o banco.
 *
 * **Toda soma de dinheiro lê `sales_revenue`, nunca `sales`.** A view já exclui
 * cancelada e suspensa, e `tools/ci/check-receita.sh` recusa um `sum()` sobre a
 * tabela crua em qualquer lugar do repositório. Filtro que depende de alguém
 * lembrar é filtro que um dia falta no relatório que decide preço.
 */

export interface VendaParaGravar {
	clientId: string;
	soldBy: string | null;
	soldAt: Date;
	venda: VendaCalculada;
	status: SituacaoDaVenda;
	/** O texto de situação original, quando a venda vem do Belle. */
	importedStatus?: string | null;
}

export async function gravarVenda(tx: TenantTx, v: VendaParaGravar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into sales
			(client_id, sold_by, sold_at, gross_cents, discount_cents, net_cents,
			 status, imported_status)
		values (${v.clientId}, ${v.soldBy}, ${v.soldAt}, ${v.venda.brutoCents},
		        ${v.venda.descontoCents}, ${v.venda.liquidoCents}, ${v.status},
		        ${v.importedStatus ?? null})
		returning id
	`.execute(tx);

	const saleId = rows[0]?.id as string;

	for (const item of v.venda.itens) {
		await sql`
			insert into sale_items
				(sale_id, kind, service_id, product_id, description, quantity,
				 unit_cents, discount_cents, net_cents, sessions)
			values (${saleId}, ${item.especie}, ${item.serviceId}, ${item.productId},
			        ${item.descricao}, ${item.quantidade}, ${item.unitarioCents},
			        ${item.descontoCents}, ${item.liquidoCents}, ${item.sessoes})
		`.execute(tx);
	}

	return saleId;
}

/**
 * Cancelar uma venda.
 *
 * `update`, e não `delete`: a venda aconteceu, e o que muda é o estado dela.
 * Apagar a linha faria o fechamento de ontem mudar hoje, o que é a definição
 * de um relatório em que ninguém confia. A coluna gerada tira o dinheiro da
 * receita sozinha.
 */
export async function cancelarVenda(
	tx: TenantTx,
	saleId: string,
	motivo: string,
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update sales set status = 'cancelled', cancelled_at = now(), cancel_reason = ${motivo}
		where id = ${saleId} and status = 'confirmed'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export interface LinhaDeVenda {
	id: string;
	clientId: string;
	cliente: string;
	vendedor: string | null;
	soldAt: Date;
	brutoCents: number;
	descontoCents: number;
	liquidoCents: number;
	status: SituacaoDaVenda;
	itens: number;
}

/**
 * As vendas do período, **inclusive as canceladas**.
 *
 * A listagem não é a receita: a recepção precisa ver o que foi cancelado, com
 * o motivo, senão o cancelamento vira um buraco inexplicável no dia. Quem soma
 * dinheiro usa `receitaDoPeriodo`.
 */
export async function lerVendas(tx: TenantTx, inicio: Date, fim: Date): Promise<LinhaDeVenda[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		cliente: string;
		vendedor: string | null;
		sold_at: Date;
		gross_cents: string;
		discount_cents: string;
		net_cents: string;
		status: SituacaoDaVenda;
		itens: string;
	}>`
		select s.id, s.client_id, c.name as cliente, p.name as vendedor, s.sold_at,
		       s.gross_cents, s.discount_cents, s.net_cents, s.status,
		       (select count(*) from sale_items i where i.sale_id = s.id) as itens
		from sales s
		join clients c on c.id = s.client_id
		left join professionals p on p.id = s.sold_by
		where s.sold_at >= ${inicio} and s.sold_at < ${fim}
		order by s.sold_at desc
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		cliente: r.cliente,
		vendedor: r.vendedor,
		soldAt: new Date(r.sold_at),
		brutoCents: Number(r.gross_cents),
		descontoCents: Number(r.discount_cents),
		liquidoCents: Number(r.net_cents),
		status: r.status,
		itens: Number(r.itens),
	}));
}

export interface Receita {
	brutoCents: number;
	descontoCents: number;
	liquidoCents: number;
	vendas: number;
}

/** A soma do período. Lê a view: cancelada e suspensa não chegam aqui. */
export async function receitaDoPeriodo(tx: TenantTx, inicio: Date, fim: Date): Promise<Receita> {
	const { rows } = await sql<{
		bruto: string | null;
		desconto: string | null;
		liquido: string | null;
		n: string;
	}>`
		select coalesce(sum(gross_cents), 0) as bruto,
		       coalesce(sum(discount_cents), 0) as desconto,
		       coalesce(sum(net_cents), 0) as liquido,
		       count(*) as n
		from sales_revenue
		where sold_at >= ${inicio} and sold_at < ${fim}
	`.execute(tx);

	const r = rows[0];
	return {
		brutoCents: Number(r?.bruto ?? 0),
		descontoCents: Number(r?.desconto ?? 0),
		liquidoCents: Number(r?.liquido ?? 0),
		vendas: Number(r?.n ?? 0),
	};
}

/** Quanto cada cliente já rendeu. Entra no motor como `valor12m`. */
export async function receitaPorCliente(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<Array<{ clientId: string; liquidoCents: number }>> {
	const { rows } = await sql<{ client_id: string; liquido: string }>`
		select client_id, sum(net_cents) as liquido
		from sales_revenue
		where sold_at >= ${inicio} and sold_at < ${fim}
		group by client_id
	`.execute(tx);
	return rows.map((r) => ({ clientId: r.client_id, liquidoCents: Number(r.liquido) }));
}

/** Quanto cada serviço rendeu. Lê a view de itens, pelo mesmo motivo. */
export async function receitaPorServico(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<Array<{ descricao: string; liquidoCents: number; itens: number }>> {
	const { rows } = await sql<{ description: string; liquido: string; n: string }>`
		select description, sum(net_cents) as liquido, count(*) as n
		from sale_items_revenue
		where sold_at >= ${inicio} and sold_at < ${fim}
		group by description
		order by sum(net_cents) desc
	`.execute(tx);
	return rows.map((r) => ({
		descricao: r.description,
		liquidoCents: Number(r.liquido),
		itens: Number(r.n),
	}));
}

/**
 * O catálogo do caixa: serviços e produtos ativos, numa lista só.
 *
 * Junta as duas tabelas porque quem está no balcão não pensa em "aba de
 * serviço" e "aba de produto" — pensa em "o que a cliente está levando".
 */
export interface OpcaoDoCatalogo {
	id: string;
	nome: string;
	precoCents: number;
	especie: "service" | "product";
}

export async function lerCatalogoDoCaixa(tx: TenantTx): Promise<OpcaoDoCatalogo[]> {
	const { rows } = await sql<{
		id: string;
		nome: string;
		preco: string;
		especie: "service" | "product";
	}>`
		select id, coalesce(display_name, name) as nome, price_cents as preco,
		       'service' as especie
		from services where active
		union all
		select id, name as nome, price_cents as preco, 'product' as especie
		from products
		order by nome
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.nome,
		precoCents: Number(r.preco),
		especie: r.especie,
	}));
}

/**
 * As clientes que podem receber uma venda.
 *
 * Quem pediu para sair continua podendo comprar: o opt-out é de contato, não
 * de atendimento. Confundir os dois é recusar dinheiro de quem só não quer
 * receber WhatsApp.
 */
export async function lerClientesParaVenda(
	tx: TenantTx,
): Promise<Array<{ id: string; nome: string }>> {
	const { rows } = await sql<{ id: string; name: string }>`
		select id, name from clients order by name
	`.execute(tx);
	return rows.map((r) => ({ id: r.id, nome: r.name }));
}
