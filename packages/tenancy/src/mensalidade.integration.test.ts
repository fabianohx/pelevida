import { aposCobranca, aposFalha, virarCiclo } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	cancelarMensalidade,
	criarMensalidade,
	criarPlano,
	gastarCredito,
	gravarEvento,
	lerMensalidades,
	lerPlanos,
	mensalidadePorAssinatura,
	registrarCobranca,
} from "./mensalidade-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Mensalidades contra o banco.
 *
 * Três coisas que só o banco prova: o saldo **não tem caminho para negativo**,
 * a reentrega do webhook **não concede crédito duas vezes**, e o saldo é a
 * soma do razão em vez de um número guardado que alguém precisa lembrar de
 * atualizar.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_mens";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let plano: string;
let contador = 0;

const HOJE = new Date("2026-09-01T12:00:00Z");
const DAQUI_UM_ANO = new Date("2027-09-01T12:00:00Z");

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin);
	await sql`create database ${sql.id(NOME)}`.execute(admin);

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shard = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 6 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-mens', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-mens", { control, shardFor: () => shard })
	).schema;

	plano = await naClinica((tx) =>
		criarPlano(tx, {
			nome: "Essencial",
			mensalidadeCents: 30000,
			creditoCents: 40000,
			validadeMeses: 12,
			creditoAcumula: true,
			tetoDeAcumuloMeses: 3,
			ativo: true,
		}),
	);
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function assinar(tx: any, nome: string, subscriptionId?: string) {
	contador += 1;
	const c = await sql<{ id: string }>`
		insert into clients (name) values (${`${nome} ${contador}`}) returning id
	`.execute(tx);
	const clientId = c.rows[0]?.id as string;
	const id = await criarMensalidade(tx, {
		clientId,
		planId: plano,
		mensalidadeCents: 30000,
		creditoCents: 40000,
		startedAt: HOJE,
		expiresOn: DAQUI_UM_ANO,
		gatewaySubscriptionId: subscriptionId ?? `sub_${contador}`,
	});
	return { id, clientId };
}

describe("o catálogo", () => {
	it("crédito acima da mensalidade é gravado sem reclamação", async () => {
		/** O banco não opina sobre a margem: ela é a oferta. */
		const planos = await naClinica((tx) => lerPlanos(tx));
		const p = planos.find((x) => x.id === plano);
		expect(p?.creditoCents).toBeGreaterThan(p?.mensalidadeCents ?? 0);
	});

	it("o banco recusa plano com mensalidade zero", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into plans (name, monthly_cents, credit_cents, validity_months)
					values ('Grátis', 0, 100, 12)
				`.execute(tx),
			),
		).rejects.toThrow(/plans_valores/);
	});
});

describe("a mensalidade congela o preço", () => {
	it("reajustar o plano não reescreve o que já foi contratado", async () => {
		/** Reajuste que reescreve história é a clínica cobrando o que não combinou. */
		const { id } = await naClinica((tx) => assinar(tx, "Congelada"));
		await naClinica((tx) =>
			sql`update plans set monthly_cents = 45000 where id = ${plano}`.execute(tx),
		);
		const m = await naClinica(async (tx) => {
			const todas = await lerMensalidades(
				tx,
				(
					await sql<{ client_id: string }>`
						select client_id from memberships where id = ${id}
					`.execute(tx)
				).rows[0]?.client_id as string,
			);
			return todas[0];
		});

		expect(m?.mensalidadeCents).toBe(30000);
		await naClinica((tx) =>
			sql`update plans set monthly_cents = 30000 where id = ${plano}`.execute(tx),
		);
	});
});

describe("o saldo não tem caminho para negativo", () => {
	it("gastar mais que o saldo é recusado", async () => {
		const r = await naClinica(async (tx) => {
			const { id } = await assinar(tx, "Sem saldo");
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 40000,
				occurredAt: HOJE,
			});
			return gastarCredito(tx, id, 50000, null);
		});

		expect(r.gastou).toBe(false);
		expect(!r.gastou && r.saldoCents).toBe(40000);
	});

	it("gastar exatamente o saldo zera e passa", async () => {
		const { r, saldo } = await naClinica(async (tx) => {
			const { id, clientId } = await assinar(tx, "Zerou");
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 40000,
				occurredAt: HOJE,
			});
			const r = await gastarCredito(tx, id, 40000, null);
			return { r, saldo: (await lerMensalidades(tx, clientId))[0]?.saldoCents };
		});

		expect(r.gastou).toBe(true);
		expect(saldo).toBe(0);
	});

	it("dois caixas gastando o mesmo último real: só um passa", async () => {
		/**
		 * As duas leem o mesmo saldo antes de qualquer uma gravar. Sem o
		 * `for update`, as duas passam e o saldo fica negativo — que é a clínica
		 * dando desconto que ninguém autorizou.
		 */
		const { id, clientId } = await naClinica((tx) => assinar(tx, "Corrida"));
		await naClinica((tx) =>
			gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 10000,
				occurredAt: HOJE,
			}),
		);

		let liberar!: () => void;
		const ambas = new Promise<void>((r) => {
			liberar = r;
		});
		let leram = 0;

		const bater = () =>
			naClinica(async (tx) => {
				await lerMensalidades(tx, clientId);
				leram += 1;
				if (leram === 2) liberar();
				else await ambas;
				return gastarCredito(tx, id, 10000, null);
			});

		const [a, b] = await Promise.all([bater(), bater()]);
		expect([a.gastou, b.gastou].filter(Boolean)).toHaveLength(1);

		const saldo = (await naClinica((tx) => lerMensalidades(tx, clientId)))[0]?.saldoCents;
		expect(saldo).toBe(0);
	});

	it("o banco recusa um gasto gravado com sinal positivo", async () => {
		/** `credit_spent` positivo seria crédito entrando disfarçado de gasto. */
		await expect(
			naClinica(async (tx) => {
				const { id } = await assinar(tx, "Sinal errado");
				await sql`
					insert into membership_events (membership_id, kind, amount_cents)
					values (${id}, 'credit_spent', 5000)
				`.execute(tx);
			}),
		).rejects.toThrow(/membership_events_sinal/);
	});
});

describe("a reentrega do webhook", () => {
	it("o mesmo evento do gateway não concede crédito duas vezes", async () => {
		/**
		 * O Asaas reentrega quando não recebe 200 rápido o bastante. Sem a chave
		 * de idempotência, a reentrega é dinheiro dado de graça.
		 */
		const { primeira, segunda, saldo } = await naClinica(async (tx) => {
			const { id, clientId } = await assinar(tx, "Reentrega");
			const evento = {
				membershipId: id,
				kind: "credit_added" as const,
				amountCents: 40000,
				occurredAt: HOJE,
				gatewayEventId: "evt_unico",
			};
			const primeira = await gravarEvento(tx, evento);
			const segunda = await gravarEvento(tx, evento);
			return { primeira, segunda, saldo: (await lerMensalidades(tx, clientId))[0]?.saldoCents };
		});

		expect(primeira).toBe(true);
		expect(segunda).toBe(false);
		expect(saldo).toBe(40000);
	});

	it("eventos sem id de gateway convivem sem conflito", async () => {
		/** Concessão manual da clínica não tem id do Asaas e não pode colidir. */
		const saldo = await naClinica(async (tx) => {
			const { id, clientId } = await assinar(tx, "Manual");
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 1000,
				occurredAt: HOJE,
			});
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 2000,
				occurredAt: HOJE,
			});
			return (await lerMensalidades(tx, clientId))[0]?.saldoCents;
		});
		expect(saldo).toBe(3000);
	});

	it("a assinatura do gateway encontra a mensalidade", async () => {
		const achada = await naClinica(async (tx) => {
			const { id } = await assinar(tx, "Achável", "sub_procurada");
			const m = await mensalidadePorAssinatura(tx, "sub_procurada");
			return m?.id === id;
		});
		expect(achada).toBe(true);
	});

	it("duas mensalidades não dividem a mesma assinatura", async () => {
		/** Dois vínculos com o mesmo `sub_` seriam duas cobranças e um crédito. */
		await expect(
			naClinica(async (tx) => {
				await assinar(tx, "Primeira", "sub_disputada");
				await assinar(tx, "Segunda", "sub_disputada");
			}),
		).rejects.toThrow(/gateway_subscription_id/);
	});
});

describe("cobrança falhando", () => {
	it("uma falha não derruba; a segunda vira inadimplência", async () => {
		const estados = await naClinica(async (tx) => {
			const { id } = await assinar(tx, "Falhou");
			let m = await mensalidadePorAssinatura(
				tx,
				(
					await sql<{ g: string }>`
						select gateway_subscription_id as g from memberships where id = ${id}
					`.execute(tx)
				).rows[0]?.g as string,
			);
			if (!m) throw new Error("sem mensalidade");

			const primeira = aposFalha({ status: m.status, falhas: m.falhas }, "cartão sem limite");
			await registrarCobranca(tx, id, primeira);

			m = { id, status: primeira.status, falhas: primeira.falhas };
			const segunda = aposFalha({ status: m.status, falhas: m.falhas }, "cartão sem limite");
			await registrarCobranca(tx, id, segunda);

			const { rows } = await sql<{ status: string; failed_attempts: number }>`
				select status, failed_attempts from memberships where id = ${id}
			`.execute(tx);
			return { primeira, final: rows[0] };
		});

		expect(estados.primeira.status).toBe("active");
		expect(estados.final?.status).toBe("past_due");
		expect(estados.final?.failed_attempts).toBe(2);
	});

	it("cobrança que passa reativa e zera o contador", async () => {
		const linha = await naClinica(async (tx) => {
			const { id } = await assinar(tx, "Voltou");
			await registrarCobranca(tx, id, { status: "past_due", falhas: 3, motivo: "x" });
			await registrarCobranca(tx, id, {
				...aposCobranca({ status: "past_due", falhas: 3 }),
				motivo: null,
			});
			const { rows } = await sql<{ status: string; failed_attempts: number }>`
				select status, failed_attempts from memberships where id = ${id}
			`.execute(tx);
			return rows[0];
		});
		expect(linha?.status).toBe("active");
		expect(linha?.failed_attempts).toBe(0);
	});

	it("cancelada não volta a ativa por cobrança atrasada", async () => {
		const status = await naClinica(async (tx) => {
			const { id } = await assinar(tx, "Cancelou");
			await cancelarMensalidade(tx, id);
			const depois = aposCobranca({ status: "cancelled", falhas: 0 });
			await registrarCobranca(tx, id, { ...depois, motivo: null });
			const { rows } = await sql<{ status: string }>`
				select status from memberships where id = ${id}
			`.execute(tx);
			return rows[0]?.status;
		});
		expect(status).toBe("cancelled");
	});
});

describe("a virada do ciclo, contra o razão", () => {
	it("expira o que passa do teto e concede o do mês", async () => {
		const saldo = await naClinica(async (tx) => {
			const { id, clientId } = await assinar(tx, "Virou");
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: 100000,
				occurredAt: HOJE,
			});

			const decisao = virarCiclo({
				saldoAnteriorCents: 100000,
				plano: { creditoCents: 40000, creditoAcumula: true, tetoDeAcumuloMeses: 3 },
			});
			await gravarEvento(tx, {
				membershipId: id,
				kind: "credit_added",
				amountCents: decisao.concederCents,
				occurredAt: HOJE,
			});
			if (decisao.expirarCents !== 0) {
				await gravarEvento(tx, {
					membershipId: id,
					kind: "credit_expired",
					amountCents: decisao.expirarCents,
					occurredAt: HOJE,
				});
			}
			return (await lerMensalidades(tx, clientId))[0]?.saldoCents;
		});

		/** Teto de 3 meses de R$ 400 = R$ 1.200. */
		expect(saldo).toBe(120000);
	});
});
