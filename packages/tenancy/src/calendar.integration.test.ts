import { puxarBloqueios } from "@pelevia/core";
import type { BlocoExterno, CalendarLink, CalendarProvider } from "@pelevia/ports";
import { CalendarError } from "@pelevia/ports";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { lerVinculos, portasDoPull } from "./calendar-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O que entra do Google, contra o banco.
 *
 * O teste que importa é o negativo: depois de sincronizar um evento que
 * **parece** um atendimento, `clients`, `appointments` e `attendances`
 * continuam exatamente como estavam.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_cal";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);
const AGORA = new Date("2026-08-22T12:00:00Z");

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let profissional: string;
let linkId: string;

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
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: urlShard, max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-cal', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-cal", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const p = await sql<{ id: string }>`
			insert into professionals (name) values ('Ludmilla') returning id
		`.execute(tx);
		const l = await sql<{ id: string }>`
			insert into calendar_links (professional_id, external_calendar_id, credentials)
			values (${p.rows[0]?.id}, 'lud@clinica.br', '{"cifrado":"v1.x.y.z"}'::jsonb)
			returning id
		`.execute(tx);
		return { p: p.rows[0]?.id as string, l: l.rows[0]?.id as string };
	});
	profissional = ids.p;
	linkId = ids.l;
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
		await sql`delete from external_blocks`.execute(tx);
		await sql`update calendar_links set status = 'connected', sync_token = null, last_error = null`.execute(
			tx,
		);
	});
});

const link = (): CalendarLink => ({
	id: linkId,
	professionalId: profissional,
	externalCalendarId: "lud@clinica.br",
	accessToken: "tok",
	syncToken: null,
});

function calendarioFalso(
	resposta: { blocos: BlocoExterno[]; syncToken: string } | CalendarError,
): CalendarProvider {
	return {
		provider: "google",
		upsert: async () => {
			throw new Error("o pull não escreve fora");
		},
		remove: async () => {
			throw new Error("o pull não escreve fora");
		},
		watch: async () => ({ channelId: "c", expiresAt: AGORA }),
		pullBlocks: async () => {
			if (resposta instanceof CalendarError) throw resposta;
			return resposta;
		},
	};
}

const bloco = (over: Partial<BlocoExterno> = {}): BlocoExterno => ({
	externalEventId: "g1",
	startsAt: new Date("2026-09-01T15:00:00Z"),
	endsAt: new Date("2026-09-01T16:00:00Z"),
	titulo: "Almoço",
	cancelado: false,
	...over,
});

async function contar(tabela: string): Promise<number> {
	const { rows } = await naClinica((tx) =>
		sql<{ n: string }>`select count(*) as n from ${sql.id(tabela)}`.execute(tx),
	);
	return Number(rows[0]?.n ?? 0);
}

describe("um evento do Google vira bloqueio e nada mais", () => {
	it("grava o bloco e ele bloqueia o horário", async () => {
		const r = await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso({ blocos: [bloco()], syncToken: "s2" }), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);

		expect(r.status).toBe("connected");
		expect(await contar("external_blocks")).toBe(1);
	});

	it("um evento que PARECE atendimento não cria cliente, agendamento nem atendimento", async () => {
		/**
		 * O modo de falha que a regra 7 previne: um compromisso pessoal escrito
		 * como "Maria Souza - retorno botox 14h" virando paciente fictícia numa
		 * agenda real.
		 */
		const antes = {
			clients: await contar("clients"),
			appointments: await contar("appointments"),
			attendances: await contar("attendances"),
		};

		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(
					tx,
					calendarioFalso({
						blocos: [bloco({ titulo: "Maria Souza - retorno botox 14h" })],
						syncToken: "s2",
					}),
					{ professionalId: profissional },
				),
				AGORA,
			),
		);

		expect({
			clients: await contar("clients"),
			appointments: await contar("appointments"),
			attendances: await contar("attendances"),
		}).toEqual(antes);
		expect(await contar("external_blocks")).toBe(1);
	});

	it("o mesmo evento em duas passadas continua sendo uma linha", async () => {
		const puxar = () =>
			naClinica((tx) =>
				puxarBloqueios(
					link(),
					portasDoPull(tx, calendarioFalso({ blocos: [bloco()], syncToken: "s" }), {
						professionalId: profissional,
					}),
					AGORA,
				),
			);
		await puxar();
		await puxar();
		expect(await contar("external_blocks")).toBe(1);
	});

	it("evento movido no Google atualiza o horário, não duplica", async () => {
		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso({ blocos: [bloco()], syncToken: "s" }), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);
		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(
					tx,
					calendarioFalso({
						blocos: [bloco({ startsAt: new Date("2026-09-01T18:00:00Z") })],
						syncToken: "s",
					}),
					{ professionalId: profissional },
				),
				AGORA,
			),
		);

		const { rows } = await naClinica((tx) =>
			sql<{ starts_at: Date }>`select starts_at from external_blocks`.execute(tx),
		);
		expect(rows).toHaveLength(1);
		expect(new Date(rows[0]?.starts_at as Date).toISOString()).toBe("2026-09-01T18:00:00.000Z");
	});

	it("evento apagado no Google some do banco", async () => {
		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso({ blocos: [bloco()], syncToken: "s" }), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);
		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(
					tx,
					calendarioFalso({ blocos: [bloco({ cancelado: true })], syncToken: "s" }),
					{
						professionalId: profissional,
					},
				),
				AGORA,
			),
		);
		expect(await contar("external_blocks")).toBe(0);
	});
});

describe("token expirado aparece na tela e não derruba nada", () => {
	it("grava `expired` com a frase, sem lançar", async () => {
		const r = await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso(new CalendarError("token_expirado", "401")), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);

		expect(r.status).toBe("expired");
		const [v] = await naClinica((tx) => lerVinculos(tx));
		expect(v?.status).toBe("expired");
		expect(v?.lastError).toMatch(/expirou/);
		// A frase é para a clínica ler, não o corpo do erro HTTP.
		expect(v?.lastError).not.toMatch(/401/);
	});

	it("a credencial cifrada continua no banco, para reconectar sem recadastro", async () => {
		await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso(new CalendarError("acesso_revogado", "403")), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);
		const [v] = await naClinica((tx) => lerVinculos(tx));
		expect(v?.status).toBe("revoked");
		expect(JSON.stringify(v?.credentials)).toContain("v1.");
	});

	it("um vínculo quebrado não impede outro de sincronizar", async () => {
		const outro = await naClinica(async (tx) => {
			const p = await sql<{ id: string }>`
				insert into professionals (name) values ('Tainá') returning id
			`.execute(tx);
			const l = await sql<{ id: string }>`
				insert into calendar_links (professional_id, external_calendar_id, credentials)
				values (${p.rows[0]?.id}, 'taina@clinica.br', '{}'::jsonb) returning id
			`.execute(tx);
			return { p: p.rows[0]?.id as string, l: l.rows[0]?.id as string };
		});

		const quebrado = await naClinica((tx) =>
			puxarBloqueios(
				link(),
				portasDoPull(tx, calendarioFalso(new CalendarError("acesso_revogado", "403")), {
					professionalId: profissional,
				}),
				AGORA,
			),
		);
		const bom = await naClinica((tx) =>
			puxarBloqueios(
				{ ...link(), id: outro.l, professionalId: outro.p },
				portasDoPull(
					tx,
					calendarioFalso({ blocos: [bloco({ externalEventId: "g9" })], syncToken: "s" }),
					{
						professionalId: outro.p,
					},
				),
				AGORA,
			),
		);

		expect(quebrado.status).toBe("revoked");
		expect(bom.status).toBe("connected");
		expect(await contar("external_blocks")).toBe(1);
	});
});
