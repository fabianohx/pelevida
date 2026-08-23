import type { Agrupamento } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Os dados de cada gráfico do catálogo.
 *
 * Uma função por gráfico, e nenhuma delas aceita "qual coluna somar". É o que
 * faz do painel um catálogo e não um construtor de fórmulas: a clínica escolhe
 * **qual** gráfico ver; o que ele calcula está aqui, em código, e passa pelo
 * mesmo `sales_revenue` do resto do sistema.
 */

const TRUNC: Record<Agrupamento, string> = { dia: "day", semana: "week", mes: "month" };

export interface PontoDaSerie {
	rotulo: string;
	valor: number;
}

/**
 * Série temporal sem buraco.
 *
 * `generate_series` à esquerda: um dia sem venda tem que aparecer como zero. Um
 * gráfico que pula o domingo desenha uma semana de seis dias e a clínica compara
 * semanas de tamanhos diferentes sem perceber.
 */
async function serieTemporal(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
	agrupamento: Agrupamento,
	// biome-ignore lint/suspicious/noExplicitAny: fragmento de SQL montado pela função chamadora
	medida: any,
): Promise<PontoDaSerie[]> {
	const passo = TRUNC[agrupamento];

	const { rows } = await sql<{ balde: Date; valor: string }>`
		with baldes as (
			select generate_series(
				date_trunc(${passo}, ${inicio}::timestamptz),
				date_trunc(${passo}, ${fim}::timestamptz - interval '1 microsecond'),
				('1 ' || ${passo})::interval
			) as balde
		)
		select b.balde, coalesce(m.valor, 0) as valor
		from baldes b
		left join (${medida}) m on m.balde = b.balde
		order by b.balde
	`.execute(tx);

	return rows.map((r) => ({
		rotulo: rotuloDoBalde(new Date(r.balde), agrupamento),
		valor: Number(r.valor),
	}));
}

function rotuloDoBalde(d: Date, agrupamento: Agrupamento): string {
	const dia = String(d.getUTCDate()).padStart(2, "0");
	const mes = String(d.getUTCMonth() + 1).padStart(2, "0");
	if (agrupamento === "mes") return `${mes}/${String(d.getUTCFullYear()).slice(2)}`;
	return `${dia}/${mes}`;
}

/** Receita: `sales_revenue`, como todo lugar que soma dinheiro. */
export async function receitaPorBalde(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
	agrupamento: Agrupamento,
): Promise<PontoDaSerie[]> {
	const passo = TRUNC[agrupamento];
	return serieTemporal(
		tx,
		inicio,
		fim,
		agrupamento,
		sql`
			select date_trunc(${passo}, sold_at) as balde, sum(net_cents) as valor
			from sales_revenue
			where sold_at >= ${inicio} and sold_at < ${fim}
			group by 1
		`,
	);
}

export async function atendimentosPorBalde(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
	agrupamento: Agrupamento,
): Promise<PontoDaSerie[]> {
	const passo = TRUNC[agrupamento];
	return serieTemporal(
		tx,
		inicio,
		fim,
		agrupamento,
		sql`
			select date_trunc(${passo}, performed_at) as balde, count(*) as valor
			from attendances
			where performed_at >= ${inicio} and performed_at < ${fim}
			group by 1
		`,
	);
}

export interface FatiaDoPainel {
	chave: string;
	rotulo: string;
	valor: number;
}

export async function receitaPorProfissional(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<FatiaDoPainel[]> {
	/**
	 * Pela venda, não pelo atendimento: quem fecha a venda é quem aparece no
	 * ranking de receita. O ranking por atendimento é outra pergunta, e
	 * responder as duas com o mesmo gráfico é como um número vira briga interna.
	 */
	const { rows } = await sql<{ id: string; nome: string; valor: string }>`
		select p.id, p.name as nome, sum(v.net_cents) as valor
		from sales_revenue v
		join professionals p on p.id = v.sold_by
		where v.sold_at >= ${inicio} and v.sold_at < ${fim}
		group by p.id, p.name
		order by 3 desc
	`.execute(tx);

	return rows.map((r) => ({ chave: r.id, rotulo: r.nome, valor: Number(r.valor) }));
}

/**
 * Formas de pagamento, **já sem a taxa**.
 *
 * O bruto do cartão é uma ilusão de dez dias: o que entra na conta é o líquido.
 * Mostrar o bruto ao lado do dinheiro compararia duas coisas diferentes.
 */
export async function porFormaDePagamento(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<FatiaDoPainel[]> {
	const { rows } = await sql<{ method: string; valor: string }>`
		select method, sum(amount_cents - coalesce(fee_cents, 0)) as valor
		from financial_entries
		where direction = 'receivable'
		  and settled_on >= ${inicio}::date and settled_on < ${fim}::date
		group by method
		order by 2 desc
	`.execute(tx);

	return rows.map((r) => ({
		chave: r.method,
		rotulo: nomeDaForma(r.method),
		valor: Number(r.valor),
	}));
}

/** Os cinco valores que o `check` de `financial_entries` aceita. */
const FORMAS: Record<string, string> = {
	pix: "Pix",
	card: "cartão",
	cash: "dinheiro",
	boleto: "boleto",
	transfer: "transferência",
};

function nomeDaForma(m: string): string {
	return FORMAS[m] ?? m;
}

export interface ConsumoDeServico {
	descricao: string;
	realizadas: number;
	vendidas: number;
	liquidoCents: number;
}

/**
 * Consumo de serviço: realizadas contra vendidas.
 *
 * Dois números que a clínica confunde o tempo todo. Um pacote de dez vendido em
 * janeiro é **uma** venda em janeiro e **dez** sessões espalhadas pelo
 * semestre; um relatório que mostrasse só um dos dois faria a clínica achar que
 * um mês foi ruim quando ele só foi de consumo.
 *
 * `full join` porque cada lado tem serviço que o outro não tem: vendido e ainda
 * não realizado, realizado e vendido em outro mês.
 */
export async function consumoDeServicos(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<ConsumoDeServico[]> {
	const { rows } = await sql<{
		descricao: string;
		realizadas: string;
		vendidas: string;
		liquido: string;
	}>`
		with feitas as (
			select s.name as descricao, count(*) as n
			from attendances a join services s on s.id = a.service_id
			where a.performed_at >= ${inicio} and a.performed_at < ${fim}
			group by s.name
		),
		vendidas as (
			select description as descricao, count(*) as n, sum(net_cents) as liquido
			from sale_items_revenue
			where sold_at >= ${inicio} and sold_at < ${fim}
			group by description
		)
		select coalesce(f.descricao, v.descricao) as descricao,
		       coalesce(f.n, 0) as realizadas,
		       coalesce(v.n, 0) as vendidas,
		       coalesce(v.liquido, 0) as liquido
		from feitas f
		full join vendidas v on v.descricao = f.descricao
		order by coalesce(v.liquido, 0) desc, coalesce(f.n, 0) desc
	`.execute(tx);

	return rows.map((r) => ({
		descricao: r.descricao,
		realizadas: Number(r.realizadas),
		vendidas: Number(r.vendidas),
		liquidoCents: Number(r.liquido),
	}));
}

export interface LinhaDoProfissional {
	id: string;
	nome: string;
	liquidoCents: number;
	vendas: number;
	atendimentos: number;
}

/**
 * O ranking por profissional, com as duas medidas.
 *
 * Receita e atendimento lado a lado, e **nunca** num gráfico só: são escalas
 * diferentes, e um eixo duplo aqui deixaria quem monta o relatório escolher
 * onde as duas linhas se cruzam. Numa tabela, cada coluna é a sua.
 */
export async function rankingDeProfissionais(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<LinhaDoProfissional[]> {
	const { rows } = await sql<{
		id: string;
		nome: string;
		liquido: string;
		vendas: string;
		atendimentos: string;
	}>`
		select p.id, p.name as nome,
		       coalesce(v.liquido, 0) as liquido,
		       coalesce(v.n, 0) as vendas,
		       coalesce(a.n, 0) as atendimentos
		from professionals p
		left join (
			select sold_by, sum(net_cents) as liquido, count(*) as n
			from sales_revenue
			where sold_at >= ${inicio} and sold_at < ${fim}
			group by sold_by
		) v on v.sold_by = p.id
		left join (
			select professional_id, count(*) as n
			from attendances
			where performed_at >= ${inicio} and performed_at < ${fim}
			group by professional_id
		) a on a.professional_id = p.id
		where coalesce(v.n, 0) > 0 or coalesce(a.n, 0) > 0
		order by coalesce(v.liquido, 0) desc
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.nome,
		liquidoCents: Number(r.liquido),
		vendas: Number(r.vendas),
		atendimentos: Number(r.atendimentos),
	}));
}
