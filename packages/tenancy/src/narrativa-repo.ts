import type { CausaCrua, FatosDoMes } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Os fatos do mês, para a narrativa.
 *
 * Este arquivo faz as contas; `packages/core/engine/narrative` escolhe as
 * palavras. A separação é o que garante o critério "o modelo nunca inventa um
 * número": a narrativa recebe números prontos e não tem por onde buscar outros.
 *
 * As causas são **identificadas**, não deduzidas de um resíduo. "Oito clientes
 * de plano não renovaram" é uma consulta que lista oito pessoas; "o ticket
 * caiu" é o que sobra depois delas. A ordem importa — atribuir tudo ao ticket
 * seria verdadeiro e inútil.
 */

/** Quantos dias depois de uma mensagem uma volta ainda conta como resposta. */
export const JANELA_DE_ATRIBUICAO_DIAS = 14;

function limitesDoMes(mesISO: string): { inicio: Date; fim: Date; anterior: Date } {
	const [ano, mes] = mesISO.split("-").map(Number) as [number, number];
	return {
		anterior: new Date(Date.UTC(mes === 1 ? ano - 1 : ano, mes === 1 ? 11 : mes - 2, 1)),
		inicio: new Date(Date.UTC(ano, mes - 1, 1)),
		fim: new Date(Date.UTC(mes === 12 ? ano + 1 : ano, mes === 12 ? 0 : mes, 1)),
	};
}

export async function fatosDoMes(tx: TenantTx, mesISO: string): Promise<FatosDoMes> {
	const { anterior, inicio, fim } = limitesDoMes(mesISO);

	const receita = await sql<{ atual: string; passado: string; n_atual: string }>`
		select
			coalesce(sum(net_cents) filter (where sold_at >= ${inicio} and sold_at < ${fim}), 0) as atual,
			coalesce(sum(net_cents) filter (where sold_at >= ${anterior} and sold_at < ${inicio}), 0)
				as passado,
			count(*) filter (where sold_at >= ${inicio} and sold_at < ${fim}) as n_atual
		from sales_revenue
		where sold_at >= ${anterior} and sold_at < ${fim}
	`.execute(tx);

	const vendasAnteriores = await sql<{ n: string }>`
		select count(*) as n from sales_revenue
		where sold_at >= ${anterior} and sold_at < ${inicio}
	`.execute(tx);

	const atendimentos = await sql<{ atual: string; passado: string }>`
		select
			count(*) filter (where performed_at >= ${inicio} and performed_at < ${fim}) as atual,
			count(*) filter (where performed_at >= ${anterior} and performed_at < ${inicio}) as passado
		from attendances
		where performed_at >= ${anterior} and performed_at < ${fim}
	`.execute(tx);

	const causas = await identificarCausas(tx, anterior, inicio, fim);

	const mensagens = await sql<{ enviadas: string; respondidas: string }>`
		select count(*) filter (where sent_at is not null) as enviadas,
		       count(*) filter (where replied_at is not null) as respondidas
		from messages
		where sent_at >= ${inicio} and sent_at < ${fim}
	`.execute(tx);

	/**
	 * A atribuição é **estimativa**, e a consulta é deliberadamente simples:
	 * comprou dentro de duas semanas depois de ter recebido. Um modelo de
	 * atribuição mais elaborado daria um número mais bonito e igualmente
	 * indemonstrável — e o número que justifica a mensalidade é o último que
	 * pode parecer mais preciso do que é.
	 */
	const atribuida = await sql<{ total: string }>`
		select coalesce(sum(v.net_cents), 0) as total
		from sales_revenue v
		where v.sold_at >= ${inicio} and v.sold_at < ${fim}
		  and exists (
			select 1 from messages m
			where m.client_id = v.client_id
			  and m.sent_at is not null
			  and m.sent_at <= v.sold_at
			  and m.sent_at > v.sold_at - make_interval(days => ${JANELA_DE_ATRIBUICAO_DIAS})
		  )
	`.execute(tx);

	return {
		mes: mesISO,
		receitaCents: Number(receita.rows[0]?.atual ?? 0),
		receitaAnteriorCents: Number(receita.rows[0]?.passado ?? 0),
		vendas: Number(receita.rows[0]?.n_atual ?? 0),
		vendasAnteriores: Number(vendasAnteriores.rows[0]?.n ?? 0),
		atendimentos: Number(atendimentos.rows[0]?.atual ?? 0),
		atendimentosAnteriores: Number(atendimentos.rows[0]?.passado ?? 0),
		causas,
		mensagensEnviadas: Number(mensagens.rows[0]?.enviadas ?? 0),
		mensagensRespondidas: Number(mensagens.rows[0]?.respondidas ?? 0),
		receitaAtribuidaCents: Number(atribuida.rows[0]?.total ?? 0),
	};
}

async function identificarCausas(
	tx: TenantTx,
	anterior: Date,
	inicio: Date,
	fim: Date,
): Promise<CausaCrua[]> {
	const causas: CausaCrua[] = [];

	/**
	 * Plano não renovado: cancelado dentro do mês. O efeito é a **mensalidade
	 * congelada no vínculo**, não o preço de tabela de hoje: quem assinou por
	 * cento e cinquenta paga cento e cinquenta, e é isso que a clínica deixa de
	 * receber. Reajuste não reescreve história aqui nem em lugar nenhum.
	 */
	const planos = await sql<{ n: string; valor: string }>`
		select count(*) as n, coalesce(sum(m.monthly_cents), 0) as valor
		from memberships m
		where m.status = 'cancelled'
		  and m.cancelled_at >= ${inicio}::date and m.cancelled_at < ${fim}::date
	`.execute(tx);

	if (Number(planos.rows[0]?.n ?? 0) > 0) {
		causas.push({
			especie: "plano_nao_renovado",
			quantidade: Number(planos.rows[0]?.n),
			efeitoCents: -Number(planos.rows[0]?.valor),
		});
	}

	/**
	 * Cliente que sumiu: comprou no mês passado e não comprou neste. O efeito é
	 * o que ela gastou no mês passado — não uma projeção, o número que
	 * realmente saiu da conta.
	 */
	const sumiram = await sql<{ n: string; valor: string }>`
		with mes_passado as (
			select client_id, sum(net_cents) as gasto
			from sales_revenue
			where sold_at >= ${anterior} and sold_at < ${inicio}
			group by client_id
		)
		select count(*) as n, coalesce(sum(gasto), 0) as valor
		from mes_passado p
		where not exists (
			select 1 from sales_revenue v
			where v.client_id = p.client_id and v.sold_at >= ${inicio} and v.sold_at < ${fim}
		)
	`.execute(tx);

	if (Number(sumiram.rows[0]?.n ?? 0) > 0) {
		causas.push({
			especie: "cliente_sumiu",
			quantidade: Number(sumiram.rows[0]?.n),
			efeitoCents: -Number(sumiram.rows[0]?.valor),
		});
	}

	/** Cliente nova: primeira compra da vida caiu neste mês. */
	const novas = await sql<{ n: string; valor: string }>`
		with primeira as (
			select client_id, min(sold_at) as quando
			from sales_revenue group by client_id
		)
		select count(*) as n, coalesce(sum(v.net_cents), 0) as valor
		from primeira p
		join sales_revenue v on v.client_id = p.client_id
			and v.sold_at >= ${inicio} and v.sold_at < ${fim}
		where p.quando >= ${inicio} and p.quando < ${fim}
	`.execute(tx);

	if (Number(novas.rows[0]?.n ?? 0) > 0) {
		causas.push({
			especie: "cliente_novo",
			quantidade: Number(novas.rows[0]?.n),
			efeitoCents: Number(novas.rows[0]?.valor),
		});
	}

	return causas;
}
