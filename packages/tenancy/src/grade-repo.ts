import type {
	DefinicaoDeCampo,
	EspecieDeOportunidade,
	FatosDaCliente,
	ResumoDaCliente,
} from "@pelevia/core";
import { sql } from "kysely";
import { lerValoresDeTodas } from "./campos-repo";
import type { TenantTx } from "./session";

/**
 * A grade de clientes.
 *
 * Uma consulta só, com as agregações em subconsultas laterais. A alternativa —
 * ler os clientes e depois somar por cliente — é o N+1 clássico: numa clínica
 * de três mil pessoas são três mil idas ao banco para montar uma tela.
 *
 * A coluna **Sinal** vem de `opportunities`, e é o ponto da tarefa: é a mesma
 * conta que monta o Radar, lida da mesma tabela, **sem o teto de cinco cards**.
 * Refazer a pontuação aqui daria uma segunda versão dela, e a segunda versão é
 * sempre a que diverge — a clínica veria um número na grade e outro no card.
 */

/** A linha da grade é o resumo do domínio. Um tipo só, para os dois lados. */
export type LinhaDaGrade = ResumoDaCliente;

/**
 * As definições visíveis para quem pediu a grade.
 *
 * Passar a lista em vez de lê-la aqui dentro é o que mantém a decisão de
 * permissão à vista de quem chama: a página já leu as definições para montar as
 * colunas, e ler de novo abriria a chance de as duas leituras discordarem — a
 * coluna existiria e a célula viria vazia, ou pior, o contrário.
 */
export async function lerGradeDeClientes(
	tx: TenantTx,
	definicoes: readonly DefinicaoDeCampo[] = [],
	limite = 5000,
): Promise<LinhaDaGrade[]> {
	/**
	 * Uma consulta para os valores, e não mais um join lateral por campo. Com
	 * dez campos personalizados, dez laterais sobre cinco mil clientes é o tipo
	 * de coisa que fica rápida no seed e lenta na clínica de verdade.
	 */
	const camposPorCliente = await lerValoresDeTodas(tx, definicoes);

	const { rows } = await sql<{
		id: string;
		name: string;
		phone_e164: string | null;
		cpf: string | null;
		consent_contact: boolean;
		opted_out_at: Date | null;
		visitas: string;
		ultima_visita: string | null;
		gasto_cents: string;
		vendas: string;
		sinal: EspecieDeOportunidade | null;
		sinal_valor_cents: string | null;
		sinal_probabilidade: string | null;
	}>`
		select
			c.id, c.name, c.phone_e164, c.cpf, c.consent_contact, c.opted_out_at,
			coalesce(a.visitas, 0) as visitas,
			to_char(a.ultima_visita, 'YYYY-MM-DD') as ultima_visita,
			coalesce(v.gasto_cents, 0) as gasto_cents,
			coalesce(v.vendas, 0) as vendas,
			o.kind as sinal,
			o.score_cents as sinal_valor_cents,
			o.return_probability as sinal_probabilidade
		from clients c
		left join lateral (
			select count(*) as visitas, max(performed_at) as ultima_visita
			from attendances where client_id = c.id
		) a on true
		-- sales_revenue, nunca sales: venda cancelada não é gasto da cliente, e a
		-- grade é uma das telas em que esse número vira decisão de preço.
		left join lateral (
			select sum(net_cents) as gasto_cents, count(*) as vendas
			from sales_revenue where client_id = c.id
		) v on true
		-- A oportunidade aberta de maior valor, qualquer que seja a rota. É aqui
		-- que o teto de cinco cards deixa de existir: o Radar filtra por
		-- route = radar e corta em cinco; a grade não filtra nem corta.
		left join lateral (
			select kind, score_cents, return_probability
			from opportunities
			where client_id = c.id and status = 'open'
			order by score_cents desc
			limit 1
		) o on true
		where c.anonymized_at is null
		order by c.name
		limit ${limite}
	`.execute(tx);

	return rows.map((r) => {
		const gasto = Number(r.gasto_cents);
		const vendas = Number(r.vendas);
		return {
			id: r.id,
			nome: r.name,
			telefone: r.phone_e164,
			cpf: r.cpf,
			contato: r.opted_out_at ? "saiu" : r.consent_contact ? "autorizado" : "sem_consentimento",
			visitas: Number(r.visitas),
			ultimaVisita: r.ultima_visita,
			gastoCents: gasto,
			/** Ticket é gasto ÷ **vendas**, não ÷ visitas: uma venda pode cobrir seis sessões. */
			ticketCents: vendas === 0 ? 0 : Math.round(gasto / vendas),
			sinal: r.sinal,
			sinalValorCents: r.sinal_valor_cents === null ? 0 : Number(r.sinal_valor_cents),
			sinalProbabilidade: r.sinal_probabilidade === null ? null : Number(r.sinal_probabilidade),
			/**
			 * Só os campos das definições **visíveis** foram lidos. O valor de um
			 * campo clínico não chega ao navegador de quem não pode lê-lo — esconder
			 * na tela deixaria o valor no HTML.
			 */
			campos: camposPorCliente.get(r.id) ?? {},
		};
	});
}

/**
 * Os fatos crus de uma cliente, para a ficha.
 *
 * Fatos, não estatísticas: datas, centavos e contagens. A aritmética é de
 * `@pelevia/core` — é o que permite testar a régua sem banco, e é onde as
 * armadilhas moram (ticket por compra e não por visita, mediana e não média).
 */
export async function lerFatosDaCliente(
	tx: TenantTx,
	clientId: string,
): Promise<FatosDaCliente | null> {
	const { rows } = await sql<{ existe: boolean }>`
		select exists (select 1 from clients where id = ${clientId}) as existe
	`.execute(tx);
	if (rows[0]?.existe !== true) return null;

	const visitas = await sql<{ dia: string }>`
		select to_char(performed_at, 'YYYY-MM-DD') as dia
		from attendances where client_id = ${clientId}
		order by performed_at
	`.execute(tx);

	const dinheiro = await sql<{ gasto: string; vendas: string }>`
		select coalesce(sum(net_cents), 0) as gasto, count(*) as vendas
		from sales_revenue where client_id = ${clientId}
	`.execute(tx);

	const agenda = await sql<{ marcados: string; faltas: string }>`
		select
			count(*) filter (where status in ('attended','no_show')) as marcados,
			count(*) filter (where status = 'no_show') as faltas
		from appointments where client_id = ${clientId}
	`.execute(tx);

	const oportunidade = await sql<{ return_probability: string; local: boolean }>`
		select o.return_probability,
		       coalesce((select s.enviadas > 0 from local_stats s where s.kind = o.kind), false) as local
		from opportunities o
		where o.client_id = ${clientId} and o.status = 'open'
		order by o.score_cents desc
		limit 1
	`.execute(tx);

	const p = oportunidade.rows[0];
	return {
		visitas: visitas.rows.map((v) => v.dia),
		gastoCents: Number(dinheiro.rows[0]?.gasto ?? 0),
		vendas: Number(dinheiro.rows[0]?.vendas ?? 0),
		agendamentos: Number(agenda.rows[0]?.marcados ?? 0),
		faltas: Number(agenda.rows[0]?.faltas ?? 0),
		probabilidadeDeRetorno: p ? Number(p.return_probability) : null,
		baseadaEmDadoLocal: p?.local === true,
	};
}
