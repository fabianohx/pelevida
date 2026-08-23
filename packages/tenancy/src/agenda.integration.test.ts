import { instanteLocal } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * A trava de dupla marcação **no banco**.
 *
 * A mesma regra existe em `@pelevia/core`, testada sem infraestrutura e com
 * mensagem em português. Ela não resolve o caso que este arquivo resolve: duas
 * recepcionistas marcando o mesmo horário ao mesmo tempo. As duas leem "livre"
 * antes de qualquer uma escrever, e nenhuma checagem em código enxerga isso.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_agenda";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let cliente: string;
let profissional: string;
let servico: string;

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
		values ('shard-ag2', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-ag2", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const c = await sql<{ id: string }>`
			insert into clients (name) values ('Maria') returning id
		`.execute(tx);
		const p = await sql<{ id: string }>`
			insert into professionals (name) values ('Ludmilla') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Botox', 60, 120000) returning id
		`.execute(tx);
		return { c: c.rows[0]?.id as string, p: p.rows[0]?.id as string, s: s.rows[0]?.id as string };
	});
	cliente = ids.c;
	profissional = ids.p;
	servico = ids.s;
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

beforeEach(async () => {
	await naClinica(async (tx) => {
		await sql`delete from attendances`.execute(tx);
		await sql`delete from appointments`.execute(tx);
		await sql`delete from external_blocks`.execute(tx);
	});
});

const marcar = (
	horaInicio: string,
	horaFim: string,
	over: { status?: string; professionalId?: string } = {},
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	tx?: any,
) => {
	const q = sql`
		insert into appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
		values (${cliente}, ${over.professionalId ?? profissional}, ${servico},
		        ${instanteLocal("2026-09-10", horaInicio)}, ${instanteLocal("2026-09-10", horaFim)},
		        ${over.status ?? "scheduled"}::appointment_status)
	`;
	return tx ? q.execute(tx) : naClinica((t) => q.execute(t));
};

describe("dupla marcação é impossível no banco", () => {
	it("dois atendimentos sobrepostos do mesmo profissional são recusados", async () => {
		await marcar("14:00", "15:00");
		await expect(marcar("14:30", "15:30")).rejects.toThrow(/appointments_sem_sobreposicao/);
	});

	it("encostar sem sobrepor é permitido", async () => {
		// `[início, fim)`: quem termina às 15h e quem começa às 15h convivem.
		await marcar("14:00", "15:00");
		await expect(marcar("15:00", "16:00")).resolves.toBeDefined();
	});

	it("profissionais diferentes no mesmo horário convivem", async () => {
		const outro = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into professionals (name) values ('Tainá') returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		await marcar("14:00", "15:00");
		await expect(marcar("14:00", "15:00", { professionalId: outro })).resolves.toBeDefined();
	});

	it.each(["cancelled", "rescheduled"])("status %s devolve o horário", async (status) => {
		await marcar("14:00", "15:00", { status });
		await expect(marcar("14:00", "15:00")).resolves.toBeDefined();
	});

	it("no_show continua ocupando", async () => {
		// O profissional ficou parado esperando; o horário não voltou a existir.
		await marcar("14:00", "15:00", { status: "no_show" });
		await expect(marcar("14:00", "15:00")).rejects.toThrow(/appointments_sem_sobreposicao/);
	});

	it("fim antes do início é recusado", async () => {
		await expect(marcar("15:00", "14:00")).rejects.toThrow(/appointments_termina_depois/);
	});

	/**
	 * O caso que só o banco resolve.
	 *
	 * Duas transações abrem, as duas veem o horário livre, as duas escrevem. Em
	 * código, ambas passariam pela checagem antes de qualquer escrita existir.
	 */
	it("duas transações simultâneas: uma passa, a outra é recusada", async () => {
		const tentar = () =>
			shard.transaction().execute(async (tx) => {
				await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
				// Ambas leem "livre" antes de qualquer uma escrever.
				await sql`select count(*) from appointments where professional_id = ${profissional}`.execute(
					tx,
				);
				await marcar("16:00", "17:00", {}, tx);
			});

		const r = await Promise.allSettled([tentar(), tentar()]);
		const ok = r.filter((x) => x.status === "fulfilled");
		const falhou = r.filter((x) => x.status === "rejected");

		expect(ok).toHaveLength(1);
		expect(falhou).toHaveLength(1);
		expect(String((falhou[0] as PromiseRejectedResult).reason)).toMatch(
			/appointments_sem_sobreposicao/,
		);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from appointments`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});
});

describe("bloqueio do Google nunca vira atendimento", () => {
	it("`external_blocks` não tem coluna de cliente nem de serviço", async () => {
		/**
		 * A garantia é estrutural. Sem coluna para pôr, o caminho de um
		 * compromisso pessoal virar paciente fictícia não existe — não é
		 * questão de alguém lembrar de não fazer.
		 */
		const { rows } = await naClinica((tx) =>
			sql<{ column_name: string }>`
				select column_name from information_schema.columns
				where table_schema = ${clinica} and table_name = 'external_blocks'
			`.execute(tx),
		);
		const colunas = rows.map((r) => r.column_name);
		expect(colunas).not.toContain("client_id");
		expect(colunas).not.toContain("service_id");
		expect(colunas).not.toContain("status");
	});

	it("o mesmo evento do Google entra uma vez só", async () => {
		const link = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into calendar_links (professional_id, external_calendar_id, credentials)
				values (${profissional}, 'lud@gmail.com', '{}'::jsonb) returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		const inserir = () =>
			naClinica((tx) =>
				sql`
					insert into external_blocks
						(calendar_link_id, professional_id, external_event_id, starts_at, ends_at, title)
					values (${link}, ${profissional}, 'evt-1',
					        ${instanteLocal("2026-09-10", "12:00")},
					        ${instanteLocal("2026-09-10", "13:00")}, 'Almoço')
				`.execute(tx),
			);
		await inserir();
		await expect(inserir()).rejects.toThrow(/external_blocks_idempotente/);
	});
});

describe("atendimento é fato separado do agendamento", () => {
	it("um atendimento sem agendamento é legítimo — encaixe acontece", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into attendances (client_id, professional_id, service_id, performed_at)
					values (${cliente}, ${profissional}, ${servico}, ${instanteLocal("2026-09-10", "11:00")})
				`.execute(tx),
			),
		).resolves.toBeDefined();
	});

	it("um agendamento não pode gerar dois atendimentos", async () => {
		const ap = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
				values (${cliente}, ${profissional}, ${servico},
				        ${instanteLocal("2026-09-10", "09:00")}, ${instanteLocal("2026-09-10", "10:00")})
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		const registrar = () =>
			naClinica((tx) =>
				sql`
					insert into attendances (appointment_id, client_id, professional_id, service_id, performed_at)
					values (${ap}, ${cliente}, ${profissional}, ${servico}, now())
				`.execute(tx),
			);
		await registrar();
		await expect(registrar()).rejects.toThrow(/appointment_id/);
	});
});
