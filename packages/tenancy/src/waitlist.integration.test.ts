import { avisarSobreVaga, confirmarVaga } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { ensureTemplate, provisionTenant } from "./provision";
import { cancelarAtendimento, portasDaConfirmacao, portasDaVaga } from "./waitlist-repo";

/**
 * A lista de espera contra o banco de verdade.
 *
 * O teste que justifica o arquivo é o da corrida: duas transações abertas ao
 * mesmo tempo, as duas confirmando a mesma vaga. Nenhum teste de unidade
 * consegue produzir esse instante.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_wait";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);
const RELOGIO = { now: () => new Date("2026-08-22T12:00:00Z"), timeZone: "America/Sao_Paulo" };

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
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
		values ('shard-wait', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-wait", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const p = await sql<{ id: string }>`
			insert into professionals (name) values ('Tainá') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Radiofrequência', 60, 30000) returning id
		`.execute(tx);
		return { p: p.rows[0]?.id as string, s: s.rows[0]?.id as string };
	});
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
		await sql`delete from waitlist_notices`.execute(tx);
		await sql`delete from waitlist_offers`.execute(tx);
		await sql`delete from waitlist_entries`.execute(tx);
		await sql`delete from appointments`.execute(tx);
		await sql`delete from clients`.execute(tx);
	});
});

const AS_14H = new Date("2026-09-01T17:00:00Z");
const AS_15H = new Date("2026-09-01T18:00:00Z");

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function cliente(tx: any, nome: string): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into clients (name, consent_contact) values (${nome}, true) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naFila(tx: any, nome: string, over: Record<string, unknown> = {}): Promise<string> {
	const c = await cliente(tx, nome);
	const { rows } = await sql<{ id: string }>`
		insert into waitlist_entries (client_id, service_id, professional_id)
		values (${c}, ${over.service_id ?? null}, ${over.professional_id ?? null})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function agendar(tx: any, nome: string): Promise<string> {
	const c = await cliente(tx, nome);
	const { rows } = await sql<{ id: string }>`
		insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
		values (${c}, ${profissional}, ${servico}, ${AS_14H}, ${AS_15H})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

describe("o cancelamento abre a vaga na hora", () => {
	it("cancelar devolve o buraco e a lista já é avisada na mesma transação", async () => {
		const r = await naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			await naFila(tx, "Ana");
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("cancelamento não devolveu a vaga");
			return avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
		});

		expect(r.avisos).toHaveLength(1);
		expect(r.avisos[0]?.texto).toMatch(/^Oi, Ana!/);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from waitlist_notices`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	it("cancelar duas vezes não abre duas vagas", async () => {
		/** Dois cliques no botão são um cancelamento só. */
		const segunda = await naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			await cancelarAtendimento(tx, ag);
			return cancelarAtendimento(tx, ag);
		});
		expect(segunda).toBeNull();
	});

	it("o horário cancelado volta a poder ser marcado", async () => {
		/**
		 * A trava de sobreposição no banco exclui cancelado. Se não excluísse,
		 * a vaga aberta seria uma vaga que ninguém consegue tomar.
		 */
		await expect(
			naClinica(async (tx) => {
				const ag = await agendar(tx, "Quem cancelou");
				await cancelarAtendimento(tx, ag);
				await agendar(tx, "Quem entrou");
			}),
		).resolves.not.toThrow();
	});

	it("quem pediu para não ser contactada não entra na fila avisada", async () => {
		const r = await naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			const e = await naFila(tx, "Saiu");
			await sql`
				update clients set opted_out_at = now()
				where id = (select client_id from waitlist_entries where id = ${e})
			`.execute(tx);
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("sem vaga");
			return avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
		});
		expect(r.avisos).toEqual([]);
	});

	it("quem pediu outra profissional não é avisada", async () => {
		const r = await naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			const outra = await sql<{ id: string }>`
				insert into professionals (name) values ('Ludmilla') returning id
			`.execute(tx);
			await naFila(tx, "Só com a Lud", { professional_id: outra.rows[0]?.id });
			await naFila(tx, "Tanto faz");
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("sem vaga");
			return avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
		});
		expect(r.avisos.map((a) => a.nome)).toEqual(["Tanto faz"]);
	});
});

describe("a corrida da confirmação", () => {
	async function vagaComDuas(): Promise<{ offerId: string; a: string; b: string }> {
		return naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			const a = await naFila(tx, "Ana");
			const b = await naFila(tx, "Bia");
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("sem vaga");
			const r = await avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
			return { offerId: r.offerId, a, b };
		});
	}

	it("duas confirmações simultâneas: uma leva, a outra é avisada", async () => {
		const { offerId, a, b } = await vagaComDuas();

		/**
		 * Duas transações abertas ao mesmo tempo. A segunda fica bloqueada no
		 * `update` até a primeira commitar, e então reavalia o `where` — que é
		 * exatamente o mecanismo em teste.
		 */
		const [ra, rb] = await Promise.all([
			naClinica((tx) => confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO)),
			naClinica((tx) => confirmarVaga(offerId, b, portasDaConfirmacao(tx), RELOGIO)),
		]);

		expect([ra.aceita, rb.aceita].filter(Boolean)).toHaveLength(1);
		const perdedora = ra.aceita ? rb : ra;
		expect(perdedora.mensagemParaEla).toMatch(/preenchido por outra pessoa/);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`
				select count(*) as n from appointments where status = 'confirmed'
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	it("quem confirmou fica com o horário e sai da fila", async () => {
		const { offerId, a } = await vagaComDuas();
		await naClinica((tx) => confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO));

		const { rows } = await naClinica((tx) =>
			sql<{ ativa: boolean; agendado: string | null; cliente: string }>`
				select e.active as ativa, o.booked_appointment_id as agendado, c.name as cliente
				from waitlist_entries e
				join waitlist_offers o on o.confirmed_entry_id = e.id
				join appointments ap on ap.id = o.booked_appointment_id
				join clients c on c.id = ap.client_id
				where e.id = ${a}
			`.execute(tx),
		);
		expect(rows[0]?.ativa).toBe(false);
		expect(rows[0]?.agendado).not.toBeNull();
		expect(rows[0]?.cliente).toBe("Ana");
	});

	it("a mesma pessoa respondendo duas vezes continua com a vaga", async () => {
		const { offerId, a } = await vagaComDuas();
		await naClinica((tx) => confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO));
		const segunda = await naClinica((tx) =>
			confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO),
		);
		expect(segunda.aceita).toBe(true);

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`select count(*) as n from appointments where status = 'confirmed'`.execute(
				tx,
			),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	it("se o horário foi marcado na mão nesse meio-tempo, a vaga continua aberta", async () => {
		/**
		 * A trava de sobreposição derruba a transação inteira, inclusive o
		 * `confirmed_entry_id`. Guardar a confirmação sem o agendamento seria
		 * dizer "o horário é seu" sobre um horário que é de outra pessoa.
		 */
		const { offerId, a } = await vagaComDuas();
		await naClinica((tx) => agendar(tx, "Marcada na recepção"));

		await expect(
			naClinica((tx) => confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO)),
		).rejects.toThrow();

		const { rows } = await naClinica((tx) =>
			sql<{ confirmed_entry_id: string | null }>`
				select confirmed_entry_id from waitlist_offers where id = ${offerId}
			`.execute(tx),
		);
		expect(rows[0]?.confirmed_entry_id).toBeNull();
	});
});

describe("a fila aprende com as respostas", () => {
	it("quem respondeu rápido antes é avisada primeiro depois", async () => {
		const nomes = await naClinica(async (tx) => {
			const rapida = await naFila(tx, "Rápida");
			const lenta = await naFila(tx, "Lenta");

			/** Histórico: uma respondeu em 5 minutos, a outra em 4 horas. */
			const antiga = await sql<{ id: string }>`
				insert into waitlist_offers (professional_id, service_id, starts_at, ends_at)
				values (${profissional}, ${servico}, ${AS_14H}, ${AS_15H}) returning id
			`.execute(tx);
			const o = antiga.rows[0]?.id;
			await sql`
				insert into waitlist_notices (offer_id, entry_id, sent_at, responded_at) values
					(${o}, ${rapida}, '2026-08-01 10:00Z', '2026-08-01 10:05Z'),
					(${o}, ${lenta},  '2026-08-01 10:00Z', '2026-08-01 14:00Z')
			`.execute(tx);

			const ag = await agendar(tx, "Quem cancelou");
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("sem vaga");
			const r = await avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
			return r.avisos.map((x) => x.nome);
		});

		expect(nomes).toEqual(["Rápida", "Lenta"]);
	});

	it("a resposta de quem perdeu também é registrada", async () => {
		const { offerId, a, b } = await naClinica(async (tx) => {
			const ag = await agendar(tx, "Quem cancelou");
			const a = await naFila(tx, "Ana");
			const b = await naFila(tx, "Bia");
			const vaga = await cancelarAtendimento(tx, ag);
			if (!vaga) throw new Error("sem vaga");
			const r = await avisarSobreVaga(vaga, vaga.appointmentId, portasDaVaga(tx));
			return { offerId: r.offerId, a, b };
		});

		await naClinica((tx) => confirmarVaga(offerId, a, portasDaConfirmacao(tx), RELOGIO));
		await naClinica((tx) => confirmarVaga(offerId, b, portasDaConfirmacao(tx), RELOGIO));

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`
				select count(*) as n from waitlist_notices where responded_at is not null
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(2);
	});
});
