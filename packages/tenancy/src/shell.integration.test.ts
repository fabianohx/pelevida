import { resumirDia } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { contextoDaClinica } from "./accounts";
import { ensureTemplate, provisionTenant } from "./provision";
import { lerRadar } from "./radar-repo";
import { contadoresDaShell } from "./shell-repo";

/**
 * Os contadores do trilho.
 *
 * O critério que justifica o arquivo é o do meio: **o selo da Agenda e o título
 * da tela contam a mesma coisa**. Eles nasceram com réguas diferentes — o selo
 * somava a falta, o título não — e o sintoma era a recepção lendo "9" no menu e
 * "8 atendimentos" no cabeçalho da mesma página. Aqui os dois passam pela mesma
 * régua e o teste compara um com o outro, não com um número escrito à mão.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_shell";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let tenantId: string;

const FUSO = "America/Sao_Paulo";
/** Meio-dia em Brasília: longe das bordas do dia em qualquer fuso do teste. */
const AGORA = new Date("2026-08-22T15:00:00Z");
const HOJE = "2026-08-22";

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
		values ('shard-shell', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);

	const p = await provisionTenant({ name: "Clínica da Praça" }, "shard-shell", {
		control,
		shardFor: () => shard,
	});
	clinica = p.schema;
	tenantId = p.tenantId;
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
		await sql`delete from stock_movements`.execute(tx);
		await sql`delete from stock_lots`.execute(tx);
		await sql`delete from products`.execute(tx);
		await sql`delete from data_subject_requests`.execute(tx);
		await sql`delete from opportunities`.execute(tx);
		await sql`delete from appointments`.execute(tx);
		await sql`delete from clients`.execute(tx);
		await sql`delete from services`.execute(tx);
		await sql`delete from professionals`.execute(tx);
	});
});

async function cliente(nome: string): Promise<string> {
	const { rows } = await naClinica((tx) =>
		sql<{ id: string }>`insert into clients (name) values (${nome}) returning id`.execute(tx),
	);
	return rows[0]?.id as string;
}

async function marcar(hora: string, status: string): Promise<string> {
	const c = await cliente(`Cliente ${hora}-${status}`);
	const { rows } = await naClinica((tx) =>
		sql<{ id: string }>`
			with p as (insert into professionals (name) values (${`Prof ${hora}${status}`}) returning id),
			     s as (insert into services (name, duration_minutes, price_cents)
			           values (${`Serviço ${hora}${status}`}, 60, 10000) returning id)
			insert into appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
			select ${c}, p.id, s.id,
			       ${`${HOJE}T${hora}:00-03:00`}::timestamptz,
			       ${`${HOJE}T${hora}:00-03:00`}::timestamptz + interval '50 minutes',
			       ${status}::appointment_status
			from p, s
			returning id
		`.execute(tx),
	);
	return rows[0]?.id as string;
}

describe("o selo da agenda e o título da tela contam a mesma coisa", () => {
	/**
	 * O critério. Os dois números saem de réguas diferentes — um do SQL, outro
	 * de `resumirDia` — e a asserção compara os dois entre si. Trocar a régua de
	 * um lado só derruba este teste, que é exatamente o que não aconteceu quando
	 * a divergência foi introduzida.
	 */
	it("cancelada, falta e remarcada ficam fora dos dois", async () => {
		await marcar("08", "attended");
		await marcar("09", "confirmed");
		await marcar("10", "scheduled");
		await marcar("11", "no_show");
		await marcar("14", "cancelled");
		await marcar("15", "rescheduled");

		const c = await naClinica((tx) => contadoresDaShell(tx, AGORA, FUSO));

		const linhas = [
			{ tipo: "atendimento" as const, status: "attended" },
			{ tipo: "atendimento" as const, status: "confirmed" },
			{ tipo: "atendimento" as const, status: "scheduled" },
			{ tipo: "atendimento" as const, status: "no_show" },
			{ tipo: "vaga" as const },
			{ tipo: "atendimento" as const, status: "rescheduled" },
			// biome-ignore lint/suspicious/noExplicitAny: só os campos que `resumirDia` lê
		] as any;

		expect(c.agenda).toBe(resumirDia(linhas).atendimentos);
		expect(c.agenda).toBe(3);
	});

	/** Amanhã não conta hoje, e a fronteira é o dia **da clínica**. */
	it("o dia é o da clínica, não o do servidor", async () => {
		await marcar("08", "confirmed");

		// 23:30 em Brasília de 22/08 já é 02:30 UTC de 23/08.
		const c = await naClinica((tx) =>
			contadoresDaShell(tx, new Date("2026-08-23T02:30:00Z"), FUSO),
		);
		expect(c.agenda).toBe(1);
	});
});

describe("os outros três selos", () => {
	it("o Radar conta só oportunidade aberta", async () => {
		const c1 = await cliente("Aberta");
		const c2 = await cliente("Resolvida");
		await naClinica((tx) =>
			sql`
				insert into opportunities
					(client_id, kind, detected_on, expected_value_cents, return_probability,
					 score_cents, evidence, route, route_reason, status)
				values (${c1}, 'return_due', ${HOJE}::date, 10000, 0.5, 5000, '{}'::jsonb,
				        'radar', 'teste', 'open'),
				       (${c2}, 'return_due', ${HOJE}::date, 10000, 0.5, 5000, '{}'::jsonb,
				        'radar', 'teste', 'approved')
			`.execute(tx),
		);

		const c = await naClinica((tx) => contadoresDaShell(tx, AGORA, FUSO));
		expect(c.radar).toBe(1);
	});

	/**
	 * O selo e a tela têm que dizer o mesmo número.
	 *
	 * A varredura noturna grava **toda** oportunidade, inclusive a que o
	 * guarda-corpo bloqueou e a que o teto reteve — é o que prova que o
	 * guarda-corpo rodou. Sem filtrar por rota, o menu de uma clínica
	 * recém-importada dizia 325 e o Radar mostrava 9.
	 */
	it("o selo conta o mesmo que a tela mostra: só o que foi para o Radar", async () => {
		const noRadar = await cliente("No Radar");
		const bloqueada = await cliente("Bloqueada");
		const retida = await cliente("Retida");

		await naClinica((tx) =>
			sql`
				insert into opportunities
					(client_id, kind, detected_on, expected_value_cents, return_probability,
					 score_cents, evidence, route, route_reason, status)
				values (${noRadar}, 'return_due', ${HOJE}::date, 10000, 0.5, 5000, '{}'::jsonb,
				        'radar', 'teste', 'open'),
				       (${bloqueada}, 'return_due', ${HOJE}::date, 10000, 0.5, 5000, '{}'::jsonb,
				        'dropped', 'sem consentimento', 'open'),
				       (${retida}, 'return_due', ${HOJE}::date, 10000, 0.5, 5000, '{}'::jsonb,
				        'held', 'fora do horário', 'open')
			`.execute(tx),
		);

		const [selo, tela] = await naClinica(async (tx) => [
			(await contadoresDaShell(tx, AGORA, FUSO)).radar,
			(await lerRadar(tx)).length,
		]);

		expect(selo).toBe(tela);
		expect(selo).toBe(1);
	});

	/**
	 * O estoque passa por `atencaoDoLote`, não por um `where` reescrito em SQL.
	 * O vencido tem quantidade e o mínimo está folgado: só a régua do core diz
	 * que ele pede atenção, então um `qty <= minimum` no lugar dela dá zero.
	 */
	it("o Estoque usa a régua do core, não uma cópia em SQL", async () => {
		await naClinica((tx) =>
			sql`
				with p as (
					insert into products (name, price_cents, track_lots, minimum_qty)
					values ('Toxina', 100000, true, 1) returning id
				), l as (
					insert into stock_lots (product_id, lot_code, expires_on)
					select p.id, 'L-VENCIDO', ${HOJE}::date - 5 from p returning id
				)
				insert into stock_movements (lot_id, kind, qty) select l.id, 'purchase', 9 from l
			`.execute(tx),
		);

		const c = await naClinica((tx) => contadoresDaShell(tx, AGORA, FUSO));
		expect(c.estoque).toBe(1);
	});

	it("a Privacidade conta o pedido que ainda não foi respondido", async () => {
		const c1 = await cliente("Pediu");
		await naClinica((tx) =>
			sql`
				insert into data_subject_requests (client_id, protocol, kind, status)
				values (${c1}, 'P-1', 'access', 'open'),
				       (${c1}, 'P-2', 'access', 'done'),
				       (${c1}, 'P-3', 'deletion', 'refused')
			`.execute(tx),
		);

		const c = await naClinica((tx) => contadoresDaShell(tx, AGORA, FUSO));
		expect(c.privacidade).toBe(1);
	});
});

describe("o cabeçalho do trilho", () => {
	/**
	 * Papel e identidade saem da **mesma** consulta. Eram duas, e as duas
	 * rodavam em toda navegação sobre o mesmo `join`.
	 */
	it("traz papel, nome de quem entrou e a praça da clínica", async () => {
		const { rows } = await sql<{ id: string }>`
			insert into users (email, name, password_hash)
			values ('sirlene@clinica.br', 'Sirlene Matos', 'x') returning id
		`.execute(control);
		const userId = rows[0]?.id as string;
		await sql`
			insert into user_tenant_access (user_id, tenant_id, role)
			values (${userId}, ${tenantId}, 'receptionist')
		`.execute(control);
		await sql`
			update tenants set city = 'Goiânia', state = 'GO' where id = ${tenantId}
		`.execute(control);

		expect(await contextoDaClinica(userId, tenantId, control)).toEqual({
			role: "receptionist",
			usuario: "Sirlene Matos",
			clinica: "Clínica da Praça",
			cidade: "Goiânia",
			uf: "GO",
		});
	});

	/**
	 * Quem não tem acesso não recebe o nome da clínica. É leitura de plano de
	 * controle: devolver o nome de uma clínica que a pessoa não acessa já é
	 * contar que ela existe.
	 */
	it("não devolve nada para quem não tem acesso", async () => {
		const { rows } = await sql<{ id: string }>`
			insert into users (email, name, password_hash)
			values ('estranho@fora.br', 'Estranho', 'x') returning id
		`.execute(control);

		expect(await contextoDaClinica(rows[0]?.id as string, tenantId, control)).toBeNull();
	});
});
