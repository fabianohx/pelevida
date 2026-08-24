import type {
	AtendimentoRecente,
	ClienteParaVarredura,
	ConfiguracaoDeAutonomia,
	DiaCivil,
	EspecieDeOportunidade,
	HistoricoDaCliente,
	PerfilComportamental,
	VagaNaAgenda,
} from "@pelevia/core";
import { montarPerfil } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A entrada da varredura noturna, lida do banco.
 *
 * O motor sempre foi função pura sobre uma estrutura de dados, e essa estrutura
 * nunca teve quem a montasse: `rodarVarredura` existia, era testado, e não tinha
 * chamador. Este arquivo é o que faltava entre o Postgres e ele.
 *
 * **Tudo agrega no banco.** Uma clínica com 8 mil atendimentos e 1400 clientes
 * cabe na memória; a próxima não cabe, e a diferença entre as duas é um `group
 * by` que já deveria estar aqui. O que sobe são linhas por cliente, nunca linhas
 * por atendimento.
 *
 * **O dia civil sai do fuso da clínica, sempre.** Um atendimento das 22h em São
 * Paulo é dia 24 para a clínica e dia 25 em UTC, e a régua de "há quantos dias
 * ela não vem" erra por um dia inteiro em todo atendimento da noite.
 */

/** Quanto histórico o perfil comportamental precisa. Duas janelas de 90 dias, com folga. */
const DIAS_DE_HISTORICO = 400;

/** Até onde olhar para trás atrás de acompanhamento pós-procedimento. */
const DIAS_DE_RECENTES = 30;

/** Até onde olhar para a frente atrás de buraco na agenda. */
const DIAS_DE_AGENDA = 14;

/**
 * Quantos dias com movimento um profissional precisa ter antes de a agenda dele
 * virar sinal. Abaixo disso, "vazio" e "novo aqui" são indistinguíveis.
 */
const MIN_DIAS_PARA_CAPACIDADE = 5;

export interface EntradaLida {
	clientes: ClienteParaVarredura[];
	recentes: AtendimentoRecente[];
	vagas: VagaNaAgenda[];
	perfis: PerfilComportamental[];
	estatisticas: Map<
		string,
		{ especie: EspecieDeOportunidade; enviadas: number; converteram: number }
	>;
	config: ConfiguracaoDeAutonomia;
}

/**
 * O que o guarda-corpo precisa saber de cada cliente.
 *
 * Vem numa consulta só, e não uma por mensagem: a varredura compõe dezenas de
 * mensagens e cada uma perguntaria de novo pela mesma coisa.
 */
export interface DadosParaGuardaCorpo {
	optedOut: boolean;
	consentiuContato: boolean;
	horasDesdeAUltima: number | null;
}

// ── clientes ──────────────────────────────────────────────────────────

interface LinhaDeCliente {
	id: string;
	ultima_visita: string | null;
	primeira_visita: string | null;
	visitas: string;
	valor_12m: string;
	birth_date: string | null;
	credito_cents: string;
	sessoes_paradas: string;
	plano_vence_em: string | null;
	tem_agendamento_futuro: boolean;
}

async function lerClientes(tx: TenantTx, fuso: string): Promise<ClienteParaVarredura[]> {
	/**
	 * Cliente anonimizada fica de fora: a LGPD apagou o que a identificava, e
	 * detectar oportunidade sobre a sobra seria mandar mensagem para um cadastro
	 * que pediu para sumir.
	 *
	 * Cliente que pediu opt-out **fica dentro**. É o guarda-corpo quem a
	 * bloqueia, e é lá que o bloqueio aparece na contagem da noite — filtrar
	 * aqui faria a mesma pessoa desaparecer sem número, que é como um filtro
	 * errado sobrevive por meses.
	 */
	const { rows } = await sql<LinhaDeCliente>`
		with visitas as (
			select client_id,
			       max((performed_at at time zone ${fuso})::date) as ultima,
			       min((performed_at at time zone ${fuso})::date) as primeira,
			       count(distinct (performed_at at time zone ${fuso})::date) as n
			from attendances
			group by client_id
		),
		receita as (
			select client_id, coalesce(sum(net_cents), 0) as v12
			from sales_revenue
			where sold_at >= now() - interval '365 days'
			group by client_id
		),
		credito as (
			select client_id,
			       coalesce(sum(credit_balance_cents), 0) as cents,
			       min(expires_on) filter (where status = 'active') as vence
			from membership_balances
			group by client_id
		),
		sessoes as (
			select client_id, coalesce(sum(sessions_left), 0) as paradas
			from package_balances
			where not expired and sessions_left > 0
			group by client_id
		),
		futuro as (
			select distinct client_id
			from appointments
			where starts_at >= now() and status not in ('cancelled', 'no_show')
		)
		select c.id,
		       to_char(v.ultima, 'YYYY-MM-DD') as ultima_visita,
		       to_char(v.primeira, 'YYYY-MM-DD') as primeira_visita,
		       coalesce(v.n, 0)::text as visitas,
		       coalesce(r.v12, 0)::text as valor_12m,
		       to_char(c.birth_date, 'YYYY-MM-DD') as birth_date,
		       coalesce(cr.cents, 0)::text as credito_cents,
		       coalesce(s.paradas, 0)::text as sessoes_paradas,
		       to_char(cr.vence, 'YYYY-MM-DD') as plano_vence_em,
		       (f.client_id is not null) as tem_agendamento_futuro
		from clients c
		left join visitas v on v.client_id = c.id
		left join receita r on r.client_id = c.id
		left join credito cr on cr.client_id = c.id
		left join sessoes s on s.client_id = c.id
		left join futuro f on f.client_id = c.id
		where c.anonymized_at is null
	`.execute(tx);

	return rows.map((r) => ({
		clientId: r.id,
		ultimaVisita: r.ultima_visita,
		primeiraVisita: r.primeira_visita,
		visitas: Number(r.visitas),
		valor12mCents: Number(r.valor_12m),
		aniversario: r.birth_date,
		creditoCents: Number(r.credito_cents),
		sessoesParadas: Number(r.sessoes_paradas),
		planoVenceEm: r.plano_vence_em,
		temAgendamentoFuturo: r.tem_agendamento_futuro,
	}));
}

// ── atendimentos recentes ─────────────────────────────────────────────

async function lerRecentes(tx: TenantTx, fuso: string): Promise<AtendimentoRecente[]> {
	/**
	 * `return_interval_days` é o que diz se o procedimento pede acompanhamento.
	 * O serviço sem intervalo cadastrado responde "não pede" — e responde isso
	 * porque ninguém disse que pede, não porque alguém disse que não. A diferença
	 * some no `boolean` e é o motivo de o campo existir na tela de serviços.
	 */
	const { rows } = await sql<{
		client_id: string;
		servico: string;
		dia: string;
		pede: boolean;
	}>`
		select a.client_id,
		       coalesce(s.display_name, s.name, 'atendimento') as servico,
		       to_char((a.performed_at at time zone ${fuso})::date, 'YYYY-MM-DD') as dia,
		       (s.return_interval_days is not null) as pede
		from attendances a
		left join services s on s.id = a.service_id
		where a.performed_at >= now() - make_interval(days => ${DIAS_DE_RECENTES})
	`.execute(tx);

	return rows.map((r) => ({
		clientId: r.client_id,
		servico: r.servico,
		dia: r.dia,
		pedeAcompanhamento: r.pede,
	}));
}

// ── buracos na agenda ─────────────────────────────────────────────────

async function lerVagas(tx: TenantTx, fuso: string): Promise<VagaNaAgenda[]> {
	/**
	 * A capacidade de um profissional é **o que ele já mostrou fazer**, não uma
	 * jornada configurada — porque não existe jornada configurada no schema, e
	 * inventar oito horas para todo mundo faria a clínica que trabalha seis
	 * parecer 25% vazia toda noite, para sempre.
	 *
	 * O percentil 90 dos dias com movimento, e não o máximo: um sábado de
	 * mutirão viraria a régua do ano inteiro.
	 */
	const { rows } = await sql<{
		dia: string;
		professional_id: string;
		ocupadas: string;
		capacidade: string;
	}>`
		with por_dia as (
			select professional_id,
			       (starts_at at time zone ${fuso})::date as dia,
			       sum(extract(epoch from (ends_at - starts_at)) / 3600.0) as horas
			from appointments
			where professional_id is not null
			  and status not in ('cancelled', 'no_show')
			  and starts_at >= now() - interval '60 days'
			group by 1, 2
		),
		capacidade as (
			select professional_id,
			       percentile_cont(0.9) within group (order by horas) as horas,
			       count(*) as dias
			from por_dia
			group by 1
			having count(*) >= ${MIN_DIAS_PARA_CAPACIDADE}
		),
		proximos as (
			select p.id as professional_id, d::date as dia
			from professionals p
			cross join generate_series(
				(now() at time zone ${fuso})::date,
				(now() at time zone ${fuso})::date + ${DIAS_DE_AGENDA}::int,
				interval '1 day'
			) as d
			where p.active
		)
		select to_char(n.dia, 'YYYY-MM-DD') as dia,
		       n.professional_id,
		       coalesce(o.horas, 0)::text as ocupadas,
		       c.horas::text as capacidade
		from proximos n
		join capacidade c on c.professional_id = n.professional_id
		left join por_dia o on o.professional_id = n.professional_id and o.dia = n.dia
	`.execute(tx);

	return rows.map((r) => {
		const totais = Number(r.capacidade);
		const ocupadas = Number(r.ocupadas);
		return {
			dia: r.dia,
			professionalId: r.professional_id,
			/** Nunca negativo: um dia acima da capacidade é dia cheio, não dia com vaga sobrando. */
			horasVagas: Math.max(0, Math.round((totais - ocupadas) * 10) / 10),
			horasTotais: Math.round(totais * 10) / 10,
		};
	});
}

// ── perfil comportamental ─────────────────────────────────────────────

async function lerPerfis(
	tx: TenantTx,
	fuso: string,
	hoje: DiaCivil,
): Promise<PerfilComportamental[]> {
	/**
	 * Os dias de visita e as compras sobem como **array por cliente**, montado
	 * no banco. Uma linha por atendimento seriam 8 mil linhas para produzir 1400
	 * perfis, e o `montarPerfil` só quer as datas.
	 */
	const { rows } = await sql<{
		client_id: string;
		visitas: string[] | null;
		compras: Array<{ dia: string; cents: number }> | null;
		situacoes: Record<string, number> | null;
	}>`
		with visitas as (
			select client_id,
			       array_agg(distinct to_char((performed_at at time zone ${fuso})::date, 'YYYY-MM-DD')) as dias
			from attendances
			where performed_at >= now() - make_interval(days => ${DIAS_DE_HISTORICO})
			group by client_id
		),
		compras as (
			select client_id,
			       jsonb_agg(jsonb_build_object(
			           'dia', to_char((sold_at at time zone ${fuso})::date, 'YYYY-MM-DD'),
			           'cents', net_cents
			       )) as itens
			from sales_revenue
			where sold_at >= now() - make_interval(days => ${DIAS_DE_HISTORICO})
			group by client_id
		),
		situacoes as (
			select client_id, jsonb_object_agg(status, n) as mapa
			from (
				select client_id, status::text as status, count(*) as n
				from appointments
				where starts_at >= now() - make_interval(days => ${DIAS_DE_HISTORICO})
				group by 1, 2
			) t
			group by client_id
		)
		select c.id as client_id, v.dias as visitas, p.itens as compras, s.mapa as situacoes
		from clients c
		left join visitas v on v.client_id = c.id
		left join compras p on p.client_id = c.id
		left join situacoes s on s.client_id = c.id
		where c.anonymized_at is null
	`.execute(tx);

	return rows.map((r) => {
		const historico: HistoricoDaCliente = {
			clientId: r.client_id,
			visitas: r.visitas ?? [],
			compras: (r.compras ?? []).map((c) => ({ dia: c.dia, cents: Number(c.cents) })),
			situacoes: r.situacoes ?? {},
		};
		return montarPerfil(historico, hoje);
	});
}

// ── configuração de autonomia ─────────────────────────────────────────

async function lerConfig(tx: TenantTx): Promise<ConfiguracaoDeAutonomia> {
	const { rows: chave } = await sql<{ autopilot_on: boolean }>`
		select autopilot_on from engine_settings
	`.execute(tx);

	const { rows: tipos } = await sql<{ kind: EspecieDeOportunidade; autonomy: string }>`
		select kind, autonomy from message_types
	`.execute(tx);

	const porEspecie: Partial<Record<EspecieDeOportunidade, "manual" | "approve" | "auto">> = {};
	for (const t of tipos) {
		porEspecie[t.kind] = t.autonomy as "manual" | "approve" | "auto";
	}

	return {
		/**
		 * Sem linha, desligado. A migração cria a linha justamente para isto não
		 * acontecer — e se acontecer, o lado seguro é o que não manda mensagem.
		 */
		autopilotLigado: chave[0]?.autopilot_on ?? false,
		porEspecie,
	};
}

async function lerEstatisticas(
	tx: TenantTx,
): Promise<Map<string, { especie: EspecieDeOportunidade; enviadas: number; converteram: number }>> {
	const { rows } = await sql<{
		kind: EspecieDeOportunidade;
		enviadas: number;
		converteram: number;
	}>`select kind, enviadas, converteram from local_stats`.execute(tx);

	return new Map(
		rows.map((r) => [
			r.kind,
			{ especie: r.kind, enviadas: Number(r.enviadas), converteram: Number(r.converteram) },
		]),
	);
}

// ── a leitura inteira ─────────────────────────────────────────────────

/**
 * Tudo que a varredura precisa, numa transação.
 *
 * **Em fila, e não em `Promise.all`.** Uma transação é uma conexão só; disparar
 * as seis juntas não as faz correr juntas — o driver as serializa e avisa que
 * vai parar de aceitar isso. O paralelismo que valeria a pena aqui seria entre
 * clínicas, e esse quem faz é o agendador.
 *
 * Uma transação porque a foto tem que ser do mesmo instante: clientes de agora
 * com agenda de dez segundos atrás produziria oportunidade sobre horário que
 * acabou de ser marcado.
 */
export async function lerEntradaDaVarredura(
	tx: TenantTx,
	hoje: DiaCivil,
	fuso: string,
): Promise<EntradaLida> {
	return {
		clientes: await lerClientes(tx, fuso),
		recentes: await lerRecentes(tx, fuso),
		vagas: await lerVagas(tx, fuso),
		perfis: await lerPerfis(tx, fuso, hoje),
		estatisticas: await lerEstatisticas(tx),
		config: await lerConfig(tx),
	};
}

/**
 * O que o guarda-corpo precisa, de todo mundo, de uma vez.
 *
 * `horasDesdeAUltima` conta a partir de `queued_at` e não de `sent_at`: uma
 * mensagem enfileirada e ainda não entregue já é uma mensagem, e a régua de
 * frequência existe para não empilhar duas em cima da cliente.
 */
export async function lerDadosParaGuardaCorpo(
	tx: TenantTx,
	agora: Date,
): Promise<Map<string, DadosParaGuardaCorpo>> {
	const { rows } = await sql<{
		id: string;
		opted_out: boolean;
		consent: boolean;
		ultima: Date | null;
	}>`
		select c.id,
		       (c.opted_out_at is not null) as opted_out,
		       c.consent_contact as consent,
		       max(m.queued_at) as ultima
		from clients c
		left join messages m on m.client_id = c.id
		group by c.id
	`.execute(tx);

	const MS_POR_HORA = 3_600_000;

	return new Map(
		rows.map((r) => [
			r.id,
			{
				optedOut: r.opted_out,
				consentiuContato: r.consent,
				horasDesdeAUltima:
					r.ultima === null ? null : (agora.getTime() - new Date(r.ultima).getTime()) / MS_POR_HORA,
			},
		]),
	);
}

/** Quantas noites esta clínica já rodou. O gestor usa para saber se pode confiar num padrão. */
export async function contarNoites(tx: TenantTx): Promise<number> {
	const { rows } = await sql<{ n: string }>`
		select count(distinct detected_on)::text as n from opportunities
	`.execute(tx);
	return Number(rows[0]?.n ?? 0);
}

// ── o que a composição precisa e o motor não ──────────────────────────

/**
 * Nome e serviços por cliente.
 *
 * Fora de `lerEntradaDaVarredura` de propósito: nada disto entra no motor.
 * `ClienteParaVarredura` não tem nome, e é assim porque a detecção não precisa
 * saber de quem é a linha — quem precisa é a composição, um passo depois. Uma
 * estrutura só com os dois juntos levaria o nome para dentro do detector, e o
 * detector é o único lugar do sistema que hoje não tem como vazar um.
 */
export interface DadosDaComposicao {
	nomes: Map<string, string>;
	servicos: Map<string, string[]>;
}

export async function lerDadosDaComposicao(tx: TenantTx): Promise<DadosDaComposicao> {
	const { rows: pessoas } = await sql<{ id: string; name: string }>`
		select id, name from clients where anonymized_at is null
	`.execute(tx);

	const { rows: feitos } = await sql<{ client_id: string; servicos: string[] }>`
		select a.client_id,
		       array_agg(distinct coalesce(s.display_name, s.name)) as servicos
		from attendances a
		join services s on s.id = a.service_id
		group by a.client_id
	`.execute(tx);

	return {
		nomes: new Map(pessoas.map((p) => [p.id, p.name])),
		servicos: new Map(feitos.map((f) => [f.client_id, f.servicos ?? []])),
	};
}

/**
 * O prompt-mestre da clínica: a camada global que ela escreveu sobre si.
 *
 * Vazio é legítimo e é o caso comum numa clínica nova. Vem como texto cru — a
 * limpeza contra injeção é de quem monta o prompt, e fazê-la aqui daria duas
 * limpezas com regras que um dia divergem.
 *
 * O filtro é por **estado ruim**, não por estado bom: o corpo de um prompt é o
 * que a clínica digitou e vale desde o primeiro instante, indexado ou não. Só
 * quarentena e falha o desqualificam, e as duas dizem que o filtro de
 * privacidade recusou o texto.
 */
export async function lerPromptMestre(tx: TenantTx): Promise<string> {
	const { rows } = await sql<{ body: string | null }>`
		select body from knowledge_sources
		where kind = 'prompt' and agent_id is null
		  and state not in ('quarantined', 'failed')
		order by created_at
		limit 1
	`.execute(tx);
	return rows[0]?.body ?? "";
}
