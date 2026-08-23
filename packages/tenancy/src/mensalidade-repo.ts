import type { Plano, SituacaoDaMensalidade } from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil, deDataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * Planos e mensalidades contra o banco.
 *
 * O saldo de crédito **não é coluna**: é a soma de `membership_events`, lida
 * pela view `membership_balances`. Saldo de dinheiro mantido à mão diverge, e
 * aqui a divergência é a cliente pagando de novo por crédito que já tinha.
 *
 * Não há caminho para o saldo ficar negativo: `gastarCredito` trava a linha da
 * mensalidade, soma o razão e só então grava. Conferido por teste com duas
 * transações concorrentes gastando o mesmo último real.
 */

// ── catálogo ──────────────────────────────────────────────────────────

export async function criarPlano(tx: TenantTx, p: Omit<Plano, "id">): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into plans (name, monthly_cents, credit_cents, validity_months,
		                   credit_rolls_over, rollover_cap_months, active)
		values (${p.nome}, ${p.mensalidadeCents}, ${p.creditoCents}, ${p.validadeMeses},
		        ${p.creditoAcumula}, ${p.tetoDeAcumuloMeses}, ${p.ativo})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

export async function lerPlanos(tx: TenantTx, apenasAtivos = false): Promise<Plano[]> {
	const { rows } = await sql<{
		id: string;
		name: string;
		monthly_cents: string;
		credit_cents: string;
		validity_months: number;
		credit_rolls_over: boolean;
		rollover_cap_months: number | null;
		active: boolean;
	}>`
		select id, name, monthly_cents, credit_cents, validity_months,
		       credit_rolls_over, rollover_cap_months, active
		from plans
		where ${apenasAtivos ? sql`active` : sql`true`}
		order by monthly_cents
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.name,
		mensalidadeCents: Number(r.monthly_cents),
		creditoCents: Number(r.credit_cents),
		validadeMeses: r.validity_months,
		creditoAcumula: r.credit_rolls_over,
		tetoDeAcumuloMeses: r.rollover_cap_months,
		ativo: r.active,
	}));
}

// ── assinatura ────────────────────────────────────────────────────────

export interface MensalidadeParaCriar {
	clientId: string;
	planId: string;
	/** Congelados aqui, não lidos do plano depois. */
	mensalidadeCents: number;
	creditoCents: number;
	startedAt: Date;
	expiresOn: Date;
	gatewaySubscriptionId: string | null;
}

export async function criarMensalidade(tx: TenantTx, m: MensalidadeParaCriar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into memberships (client_id, plan_id, monthly_cents, credit_cents,
		                         started_at, expires_on, gateway_subscription_id)
		values (${m.clientId}, ${m.planId}, ${m.mensalidadeCents}, ${m.creditoCents},
		        ${dataCivil(m.startedAt)}::date, ${dataCivil(m.expiresOn)}::date,
		        ${m.gatewaySubscriptionId})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

export interface SaldoDaMensalidade {
	id: string;
	clientId: string;
	planId: string;
	mensalidadeCents: number;
	creditoCents: number;
	status: SituacaoDaMensalidade;
	saldoCents: number;
	startedAt: Date;
	expiresOn: Date;
	falhas: number;
	ultimaFalha: string | null;
}

export async function lerMensalidades(
	tx: TenantTx,
	clientId: string,
): Promise<SaldoDaMensalidade[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		plan_id: string;
		monthly_cents: string;
		credit_cents: string;
		status: SituacaoDaMensalidade;
		credit_balance_cents: string;
		started_at: Date;
		expires_on: Date;
		failed_attempts: number;
		last_failure_reason: string | null;
	}>`
		select id, client_id, plan_id, monthly_cents, credit_cents, status,
		       credit_balance_cents, started_at, expires_on, failed_attempts, last_failure_reason
		from membership_balances
		where client_id = ${clientId}
		order by started_at desc
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		planId: r.plan_id,
		mensalidadeCents: Number(r.monthly_cents),
		creditoCents: Number(r.credit_cents),
		status: r.status,
		saldoCents: Number(r.credit_balance_cents),
		startedAt: deDataCivil(r.started_at) as Date,
		expiresOn: deDataCivil(r.expires_on) as Date,
		falhas: r.failed_attempts,
		ultimaFalha: r.last_failure_reason,
	}));
}

// ── razão do crédito ──────────────────────────────────────────────────

export type EspecieDeEvento =
	| "charged"
	| "failed"
	| "credit_added"
	| "credit_spent"
	| "credit_expired";

export interface EventoParaGravar {
	membershipId: string;
	kind: EspecieDeEvento;
	amountCents: number;
	occurredAt: Date;
	saleId?: string | null;
	gatewayEventId?: string | null;
	payload?: unknown;
}

/**
 * Grava um evento. Devolve `false` quando o gateway reentregou o mesmo.
 *
 * `on conflict (gateway_event_id) do nothing`: o Asaas reentrega webhook
 * quando não recebe 200 rápido o bastante, e sem isto a reentrega vira crédito
 * concedido duas vezes.
 */
export async function gravarEvento(tx: TenantTx, e: EventoParaGravar): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		insert into membership_events
			(membership_id, kind, amount_cents, occurred_at, sale_id, gateway_event_id, gateway_payload)
		values (${e.membershipId}, ${e.kind}, ${e.amountCents}, ${e.occurredAt},
		        ${e.saleId ?? null}, ${e.gatewayEventId ?? null},
		        ${e.payload === undefined ? null : JSON.stringify(e.payload)})
		on conflict (gateway_event_id) do nothing
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export type ResultadoDoGasto =
	| { gastou: true; restanteCents: number }
	| { gastou: false; motivo: "sem_saldo"; saldoCents: number };

/**
 * Gasta crédito no caixa.
 *
 * `for update` na mensalidade **antes** de somar o razão. Sem o cadeado, duas
 * vendas simultâneas leem o mesmo saldo e as duas passam — e o saldo fica
 * negativo, que é a clínica dando desconto que ninguém autorizou. É a mesma
 * lição do consumo de pacote, e o teste concorrente é o mesmo formato.
 */
export async function gastarCredito(
	tx: TenantTx,
	membershipId: string,
	valorCents: number,
	saleId: string | null,
): Promise<ResultadoDoGasto> {
	if (valorCents <= 0) return { gastou: false, motivo: "sem_saldo", saldoCents: 0 };

	const dono = await sql<{ id: string }>`
		select id from memberships where id = ${membershipId} for update
	`.execute(tx);
	if (!dono.rows[0]) return { gastou: false, motivo: "sem_saldo", saldoCents: 0 };

	const atual = await sql<{ saldo: string }>`
		select coalesce(sum(amount_cents), 0) as saldo
		from membership_events
		where membership_id = ${membershipId}
		  and kind in ('credit_added','credit_spent','credit_expired')
	`.execute(tx);

	const saldo = Number(atual.rows[0]?.saldo ?? 0);
	if (saldo < valorCents) return { gastou: false, motivo: "sem_saldo", saldoCents: saldo };

	await sql`
		insert into membership_events (membership_id, kind, amount_cents, sale_id)
		values (${membershipId}, 'credit_spent', ${-valorCents}, ${saleId})
	`.execute(tx);

	return { gastou: true, restanteCents: saldo - valorCents };
}

/** Atualiza o estado de cobrança. Só o webhook chama. */
export async function registrarCobranca(
	tx: TenantTx,
	membershipId: string,
	estado: { status: SituacaoDaMensalidade; falhas: number; motivo: string | null },
): Promise<void> {
	await sql`
		update memberships
		set status = ${estado.status}, failed_attempts = ${estado.falhas},
		    last_failure_reason = ${estado.motivo}
		where id = ${membershipId}
	`.execute(tx);
}

export async function cancelarMensalidade(tx: TenantTx, membershipId: string): Promise<void> {
	await sql`
		update memberships set status = 'cancelled', cancelled_at = current_date
		where id = ${membershipId} and status <> 'cancelled'
	`.execute(tx);
}

/** A mensalidade de uma assinatura do gateway, dentro desta clínica. */
export async function mensalidadePorAssinatura(
	tx: TenantTx,
	subscriptionId: string,
): Promise<{ id: string; status: SituacaoDaMensalidade; falhas: number } | null> {
	const { rows } = await sql<{
		id: string;
		status: SituacaoDaMensalidade;
		failed_attempts: number;
	}>`
		select id, status, failed_attempts from memberships
		where gateway_subscription_id = ${subscriptionId}
	`.execute(tx);
	const r = rows[0];
	return r ? { id: r.id, status: r.status, falhas: r.failed_attempts } : null;
}
