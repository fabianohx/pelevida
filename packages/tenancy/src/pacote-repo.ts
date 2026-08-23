import type { SaldoDePacote, SessoesConcedidas } from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil, deDataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * Pacotes contra o banco.
 *
 * **Não existe função que baixe sessão sem atendimento.** `consumirSessao`
 * exige `attendanceId`, e a chave estrangeira exige que a linha exista. Não é
 * uma regra que alguém segue; é a única assinatura disponível.
 *
 * O saldo vem sempre de `package_balances`, a view que conta o razão. Contador
 * guardado divergiria no primeiro caminho novo que esquecesse de incrementá-lo,
 * e a divergência aparece como sessão sumida, com a cliente na recepção.
 */

export interface PacoteParaCriar {
	clientId: string;
	saleItemId: string | null;
	serviceId: string;
	sessionsTotal: number;
	expiresAt: Date | null;
}

export async function criarPacote(tx: TenantTx, p: PacoteParaCriar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into packages (client_id, sale_item_id, service_id, sessions_total, expires_at)
		values (${p.clientId}, ${p.saleItemId}, ${p.serviceId}, ${p.sessionsTotal},
		        ${dataCivil(p.expiresAt)}::date)
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/**
 * Os pacotes que uma venda concedeu.
 *
 * Roda na mesma transação da venda: pacote criado depois, num segundo passo,
 * é pacote que some quando o segundo passo falha — e a cliente pagou.
 */
export async function criarPacotesDaVenda(
	tx: TenantTx,
	clientId: string,
	concessoes: readonly SessoesConcedidas[],
	validadeDias: number | null = null,
): Promise<string[]> {
	const ids: string[] = [];
	for (const c of concessoes) {
		ids.push(
			await criarPacote(tx, {
				clientId,
				saleItemId: null,
				serviceId: c.serviceId,
				sessionsTotal: c.sessoes,
				expiresAt: validadeDias === null ? null : emDias(validadeDias),
			}),
		);
	}
	return ids;
}

function emDias(dias: number): Date {
	const d = new Date();
	d.setUTCDate(d.getUTCDate() + dias);
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function lerSaldos(tx: TenantTx, clientId: string): Promise<SaldoDePacote[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		service_id: string;
		sessions_total: number;
		sessions_used: number;
		sessions_left: number;
		expires_at: Date | null;
		created_at: Date;
	}>`
		select id, client_id, service_id, sessions_total, sessions_used, sessions_left,
		       expires_at, created_at
		from package_balances
		where client_id = ${clientId}
		order by created_at
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		serviceId: r.service_id,
		sessionsTotal: Number(r.sessions_total),
		sessionsUsed: Number(r.sessions_used),
		sessionsLeft: Number(r.sessions_left),
		expiresAt: deDataCivil(r.expires_at),
		compradoEm: new Date(r.created_at),
	}));
}

export type ResultadoDoConsumo =
	| { consumiu: true; consumptionId: string }
	/** Já havia consumo para este atendimento. Segundo toque, não erro. */
	| { consumiu: false; motivo: "ja_consumido" }
	/** O saldo acabou entre a leitura e a escrita. */
	| { consumiu: false; motivo: "sem_saldo" };

/**
 * Baixa uma sessão. Exige o atendimento.
 *
 * **`for update` na linha do pacote antes de contar.** Sem o cadeado, duas
 * transações concorrentes leem a mesma contagem sob `read committed`, as duas
 * acham que sobra saldo e as duas gravam — com `attendance_id` diferentes, a
 * unicidade não pega. Um teste de duas baixas simultâneas na última sessão
 * mostrou exatamente isso antes desta linha existir.
 *
 * A unicidade em `attendance_id` continua necessária, para outra coisa: o
 * mesmo atendimento passando duas vezes pelo caminho.
 */
export async function consumirSessao(
	tx: TenantTx,
	packageId: string,
	attendanceId: string,
): Promise<ResultadoDoConsumo> {
	const dono = await sql<{ id: string }>`
		select id from packages where id = ${packageId} for update
	`.execute(tx);
	if (!dono.rows[0]) return { consumiu: false, motivo: "sem_saldo" };

	const { rows } = await sql<{ id: string }>`
		insert into package_consumptions (package_id, attendance_id)
		select ${packageId}, ${attendanceId}
		where (
			select p.sessions_total > (
				select count(*) from package_consumptions c where c.package_id = p.id
			)
			from packages p where p.id = ${packageId}
		)
		on conflict (attendance_id) do nothing
		returning id
	`.execute(tx);

	if (rows[0]) return { consumiu: true, consumptionId: rows[0].id };

	const jaTem = await sql<{ id: string }>`
		select id from package_consumptions where attendance_id = ${attendanceId}
	`.execute(tx);

	return jaTem.rows[0]
		? { consumiu: false, motivo: "ja_consumido" }
		: { consumiu: false, motivo: "sem_saldo" };
}

/** Devolve a sessão. Só existe caminho por aqui, e é auditado por quem chama. */
export async function devolverSessao(tx: TenantTx, attendanceId: string): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		delete from package_consumptions where attendance_id = ${attendanceId} returning id
	`.execute(tx);
	return rows.length > 0;
}

// ── o sinal do motor ──────────────────────────────────────────────────

export interface PerfilBruto {
	clientId: string;
	valor12mCents: number;
	diasSemComprar: number | null;
	ultimaCompra: Date | null;
	compras: number;
	sessoesRecentes: number;
}

/**
 * O que o motor precisa saber sobre consumo, por cliente.
 *
 * Uma consulta só, porque são três agregações sobre as mesmas linhas e
 * três idas ao banco dariam três fotos de instantes diferentes.
 */
export async function lerPerfisDeConsumo(
	tx: TenantTx,
	agora: Date,
	janelaDeSessoesDias = 90,
): Promise<PerfilBruto[]> {
	const doze = new Date(agora);
	doze.setUTCFullYear(doze.getUTCFullYear() - 1);
	const desde = new Date(agora.getTime() - janelaDeSessoesDias * 24 * 60 * 60 * 1000);

	const { rows } = await sql<{
		client_id: string;
		valor: string;
		ultima_compra: Date | null;
		compras: string;
		sessoes: string;
	}>`
		with receita as (
			select client_id, sum(net_cents) as valor, max(sold_at) as ultima, count(*) as n
			from sales_revenue where sold_at >= ${doze}
			group by client_id
		),
		sessoes as (
			select p.client_id, count(*) as n
			from package_consumptions c
			join packages p on p.id = c.package_id
			where c.consumed_at >= ${desde}
			group by p.client_id
		)
		select cl.id as client_id,
		       coalesce(r.valor, 0) as valor,
		       r.ultima as ultima_compra,
		       coalesce(r.n, 0) as compras,
		       coalesce(s.n, 0) as sessoes
		from clients cl
		left join receita r on r.client_id = cl.id
		left join sessoes s on s.client_id = cl.id
		where r.client_id is not null or s.client_id is not null
	`.execute(tx);

	return rows.map((r) => {
		const ultima = r.ultima_compra ? new Date(r.ultima_compra) : null;
		return {
			clientId: r.client_id,
			valor12mCents: Number(r.valor),
			ultimaCompra: ultima,
			diasSemComprar:
				ultima === null
					? null
					: Math.floor((agora.getTime() - ultima.getTime()) / (24 * 60 * 60 * 1000)),
			compras: Number(r.compras),
			sessoesRecentes: Number(r.sessoes),
		};
	});
}
