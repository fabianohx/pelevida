import type { EspecieDeOportunidade, VeredictoDoGuardaCorpo } from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil, deDataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * O Radar contra o banco.
 *
 * A leitura junta oportunidade e mensagem porque o card precisa das duas: a
 * evidência vem da oportunidade, o texto pronto vem da mensagem. Duas consultas
 * dariam duas fotos de instantes diferentes, e o card mostraria a evidência de
 * uma e o texto de outra.
 */

/** Doze números, um por mês, do mais antigo para o mais novo. */
export type HistoricoDeVisitas = number[];

export const MESES_DE_HISTORICO = 12;

export interface CardDoRadar {
	id: string;
	messageId: string | null;
	clientId: string | null;
	cliente: string;
	especie: EspecieDeOportunidade;
	valorEsperadoCents: number;
	probabilidade: number;
	/** A conta que o card mostra. */
	evidencia: Record<string, string>;
	motivoDaRota: string;
	corpo: string;
	status: string;
	detectadaEm: Date;
	/**
	 * Quantas vezes ela veio em cada um dos últimos doze meses.
	 *
	 * Lido **na hora de mostrar**, e não gravado junto da oportunidade. O card
	 * pode ficar aberto o dia inteiro, e uma cliente que apareceu de manhã tem
	 * que aparecer no gráfico à tarde — congelar na detecção daria um histórico
	 * que envelhece dentro da tela.
	 */
	historico: HistoricoDeVisitas;
}

export async function lerRadar(tx: TenantTx): Promise<CardDoRadar[]> {
	const { rows } = await sql<{
		id: string;
		message_id: string | null;
		client_id: string | null;
		cliente: string | null;
		kind: EspecieDeOportunidade;
		score_cents: string;
		return_probability: string;
		evidence: Record<string, string>;
		route_reason: string;
		body: string | null;
		status: string;
		detected_on: Date;
	}>`
		select o.id, m.id as message_id, o.client_id, c.name as cliente, o.kind,
		       o.score_cents, o.return_probability, o.evidence, o.route_reason,
		       m.body, o.status, o.detected_on
		from opportunities o
		left join clients c on c.id = o.client_id
		left join messages m on m.opportunity_id = o.id
		where o.route = 'radar' and o.status = 'open'
		order by o.score_cents desc
	`.execute(tx);

	const historicos = await historicoDeVisitas(
		tx,
		rows.map((r) => r.client_id).filter((id): id is string => id !== null),
	);

	return rows.map((r) => ({
		id: r.id,
		messageId: r.message_id,
		clientId: r.client_id,
		historico: (r.client_id ? historicos.get(r.client_id) : undefined) ?? mesesVazios(),
		cliente: r.cliente ?? "A clínica",
		especie: r.kind,
		valorEsperadoCents: Number(r.score_cents),
		probabilidade: Number(r.return_probability),
		evidencia: r.evidence,
		motivoDaRota: r.route_reason,
		corpo: r.body ?? "",
		status: r.status,
		detectadaEm: deDataCivil(r.detected_on) as Date,
	}));
}

/**
 * O que o piloto automático fez hoje.
 *
 * O Radar vazio **não diz "nada por aqui"**: diz o que foi resolvido sozinho.
 * Uma tela vazia sem explicação faz a clínica achar que o motor parou, e a
 * primeira reação a isso é desligar o piloto automático.
 */
export interface ResumoDaNoite {
	automaticas: number;
	retidas: number;
	bloqueadas: number;
	rodouEm: Date | null;
}

export async function lerResumoDaNoite(tx: TenantTx, dia: Date): Promise<ResumoDaNoite> {
	const { rows } = await sql<{
		automaticas: string;
		bloqueadas: string;
		retidas: string;
		rodou: Date | null;
	}>`
		select
			count(*) filter (where route = 'autopilot')::text as automaticas,
			count(*) filter (where route = 'dropped')::text as bloqueadas,
			(select count(*) from platform_audit a
			 where a.event = 'radar_overflow' and a.at::date = ${dataCivil(dia)}::date)::text as retidas,
			max(created_at) as rodou
		from opportunities
		where detected_on = ${dataCivil(dia)}::date
	`.execute(tx);

	const r = rows[0];
	return {
		automaticas: Number(r?.automaticas ?? 0),
		bloqueadas: Number(r?.bloqueadas ?? 0),
		retidas: Number(r?.retidas ?? 0),
		rodouEm: r?.rodou ? new Date(r.rodou) : null,
	};
}

export type DecisaoDoCard = "approved" | "edited" | "rejected";

/**
 * Resolve um card.
 *
 * `where status = 'open'`: dois cliques, ou duas abas, resolvem uma vez só. Sem
 * isso, aprovar duas vezes enfileiraria duas mensagens para a mesma cliente.
 */
export async function resolverCard(
	tx: TenantTx,
	opportunityId: string,
	decisao: DecisaoDoCard,
	userId: string,
	motivo?: string,
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update opportunities
		set status = ${decisao}, resolved_at = now(), resolved_by = ${userId}
		where id = ${opportunityId} and status = 'open'
		returning id
	`.execute(tx);

	if (rows.length === 0) return false;

	if (decisao === "rejected" && motivo) {
		/**
		 * O motivo da recusa é o que ensina o motor. Recusa sem motivo é um
		 * número; com motivo é uma correção.
		 */
		await sql`
			insert into platform_audit (event, opportunity_id, detail)
			values ('card_rejected', ${opportunityId}, ${JSON.stringify({ motivo })}::jsonb)
		`.execute(tx);
	}
	return true;
}

/**
 * Guarda a edição humana **sem perder o rascunho**.
 *
 * `body_original` só é preenchido na primeira edição: editar duas vezes não
 * pode apagar o que o motor tinha escrito, porque é a diferença entre os dois
 * que mede se o motor está melhorando.
 */
export async function editarMensagem(
	tx: TenantTx,
	messageId: string,
	novoCorpo: string,
): Promise<void> {
	await sql`
		update messages
		set body_original = coalesce(body_original, body), body = ${novoCorpo}
		where id = ${messageId}
	`.execute(tx);
}

/** Põe a mensagem na fila de envio. O `check` do banco recusa bloqueada. */
/**
 * Põe a mensagem na fila, com hora de partida.
 *
 * `sendAfter` vem de `quandoSai`, calculado na aprovação: é ele que dá a janela
 * de desfazer e é ele que respeita o silêncio da noite. O remetente só pega o
 * que já passou da hora.
 */
export async function enfileirarMensagem(
	tx: TenantTx,
	messageId: string,
	sendAfter: Date,
): Promise<void> {
	await sql`
		update messages set queued_at = now(), send_after = ${sendAfter} where id = ${messageId}
	`.execute(tx);
}

/**
 * Tira a mensagem da fila e devolve o card ao Radar.
 *
 * Só enquanto ela **não saiu e ainda não pode sair**. Depois de `send_after`, o
 * remetente pode já ter pegado a linha, e um desfazer que chega tarde é pior
 * que nenhum: a pessoa fica achando que cancelou.
 *
 * As duas escritas na mesma transação. Mensagem fora da fila com card resolvido
 * é uma oportunidade que sumiu sem ninguém decidir nada.
 */
export async function desfazerEnvio(
	tx: TenantTx,
	opportunityId: string,
	agora: Date,
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update messages set queued_at = null, send_after = null
		where opportunity_id = ${opportunityId}
		  and sent_at is null
		  and send_after is not null
		  and send_after > ${agora}
		returning id
	`.execute(tx);

	if (rows.length === 0) return false;

	await sql`
		update opportunities set status = 'open', resolved_at = null, resolved_by = null
		where id = ${opportunityId}
	`.execute(tx);

	await sql`
		insert into platform_audit (event, opportunity_id, detail)
		values ('card_undone', ${opportunityId}, '{}'::jsonb)
	`.execute(tx);

	return true;
}

export interface OportunidadeParaGravar {
	clientId: string | null;
	especie: EspecieDeOportunidade;
	detectadaEm: Date;
	valorEsperadoCents: number;
	probabilidade: number;
	scoreCents: number;
	evidencia: Record<string, string>;
	rota: "autopilot" | "radar" | "held" | "dropped";
	motivoDaRota: string;
	expiraEm: Date | null;
}

/**
 * Grava a oportunidade da noite.
 *
 * `on conflict do nothing` sobre `(client_id, kind, detected_on)`: a varredura
 * rodando duas vezes na mesma noite não duplica card.
 */
export async function gravarOportunidade(
	tx: TenantTx,
	o: OportunidadeParaGravar,
): Promise<string | null> {
	const { rows } = await sql<{ id: string }>`
		insert into opportunities
			(client_id, kind, detected_on, expected_value_cents, return_probability,
			 score_cents, evidence, route, route_reason, expires_on)
		values (${o.clientId}, ${o.especie}, ${dataCivil(o.detectadaEm)}::date,
		        ${o.valorEsperadoCents}, ${o.probabilidade}, ${o.scoreCents},
		        ${JSON.stringify(o.evidencia)}::jsonb, ${o.rota}, ${o.motivoDaRota},
		        ${dataCivil(o.expiraEm)}::date)
		on conflict (client_id, kind, detected_on) where client_id is not null do nothing
		returning id
	`.execute(tx);
	return rows[0]?.id ?? null;
}

export async function gravarMensagem(
	tx: TenantTx,
	m: {
		clientId: string;
		opportunityId: string;
		canal: string;
		corpo: string;
		veredicto: VeredictoDoGuardaCorpo;
	},
): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into messages (client_id, opportunity_id, channel, body, guardrail_verdict)
		values (${m.clientId}, ${m.opportunityId}, ${m.canal}, ${m.corpo},
		        ${JSON.stringify(m.veredicto)}::jsonb)
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/** Registra o que o teto reteve. É o número que diz se cinco é pouco. */
export async function registrarExcedente(
	tx: TenantTx,
	opportunityId: string | null,
	posicao: number,
): Promise<void> {
	await sql`
		insert into platform_audit (event, opportunity_id, detail)
		values ('radar_overflow', ${opportunityId}, ${JSON.stringify({ posicao })}::jsonb)
	`.execute(tx);
}

/** O que o motor aprendeu, por espécie. Lido dentro de `withTenant`. */
export async function lerEstatisticasLocais(
	tx: TenantTx,
): Promise<Map<string, { especie: EspecieDeOportunidade; enviadas: number; converteram: number }>> {
	const { rows } = await sql<{
		kind: EspecieDeOportunidade;
		enviadas: number;
		converteram: number;
	}>`
		select kind, enviadas, converteram from local_stats
	`.execute(tx);

	return new Map(
		rows.map((r) => [
			r.kind,
			{ especie: r.kind, enviadas: Number(r.enviadas), converteram: Number(r.converteram) },
		]),
	);
}

/**
 * O relatório do gestor, do dia.
 *
 * `on conflict do update` porque a noite pode repetir depois de uma queda, e a
 * rodada mais nova é a que vale — a anterior morreu antes de terminar.
 */
export async function gravarRelatorioDaNoite(
	tx: TenantTx,
	dia: string,
	corpo: string,
): Promise<void> {
	await sql`
		insert into night_reports (day, body) values (${dia}::date, ${corpo})
		on conflict (day) do update set body = excluded.body, created_at = now()
	`.execute(tx);
}

/** O relatório mais recente. Nulo numa clínica onde o gestor ainda não rodou. */
export async function lerRelatorioDaNoite(
	tx: TenantTx,
): Promise<{ dia: string; corpo: string } | null> {
	const { rows } = await sql<{ dia: string; body: string }>`
		select to_char(day, 'YYYY-MM-DD') as dia, body
		from night_reports order by day desc limit 1
	`.execute(tx);
	const r = rows[0];
	return r === undefined ? null : { dia: r.dia, corpo: r.body };
}

function mesesVazios(): HistoricoDeVisitas {
	return Array.from({ length: MESES_DE_HISTORICO }, () => 0);
}

/**
 * Visitas por mês, para as clientes que estão na tela.
 *
 * Uma consulta para as cinco, e não uma por card: o Radar mostra no máximo
 * cinco, mas "no máximo cinco" é a razão de caber uma consulta — não a razão de
 * caber cinco.
 *
 * A grade de meses é gerada **no banco**, com `generate_series`, para que mês
 * sem visita apareça como zero em vez de sumir. Um gráfico que pula os meses
 * vazios é um gráfico que esconde exatamente o que se quer ver aqui.
 */
export async function historicoDeVisitas(
	tx: TenantTx,
	clientIds: readonly string[],
): Promise<Map<string, HistoricoDeVisitas>> {
	if (clientIds.length === 0) return new Map();

	const { rows } = await sql<{ client_id: string; posicao: number; visitas: string }>`
		with meses as (
			select
				generate_series(0, ${MESES_DE_HISTORICO - 1}) as atras
		),
		grade as (
			select c.id as client_id,
			       ${MESES_DE_HISTORICO - 1} - m.atras as posicao,
			       date_trunc('month', current_date) - make_interval(months => m.atras) as inicio
			from unnest(${sql.val([...clientIds])}::uuid[]) as c(id)
			cross join meses m
		)
		select g.client_id, g.posicao,
		       count(a.id)::text as visitas
		from grade g
		left join attendances a
		  on a.client_id = g.client_id
		 and a.performed_at >= g.inicio
		 and a.performed_at < g.inicio + interval '1 month'
		group by g.client_id, g.posicao
	`.execute(tx);

	const fora = new Map<string, HistoricoDeVisitas>();
	for (const r of rows) {
		const atual = fora.get(r.client_id) ?? mesesVazios();
		atual[r.posicao] = Number(r.visitas);
		fora.set(r.client_id, atual);
	}
	return fora;
}
