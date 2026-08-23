import {
	concluir,
	escolherPacote,
	pararamDeComprar,
	queimandoPacoteSemComprar,
} from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { gravarAtendimento, lerParaConcluir } from "./atendimento-repo";
import {
	consumirSessao,
	criarPacote,
	devolverSessao,
	lerPerfisDeConsumo,
	lerSaldos,
} from "./pacote-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Pacotes contra o banco.
 *
 * Dois testes justificam o arquivo. O primeiro é o critério da tarefa em uma
 * linha: **não existe caminho que baixe sessão sem atendimento** — a chave
 * estrangeira recusa. O segundo é o sinal do motor: cliente queimando pacote
 * com zero compras, montado com dados de verdade no banco.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_pacote";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let profissional: string;
let servico: string;
let outroServico: string;

const AGORA = new Date("2026-09-01T14:00:00Z");
let contador = 0;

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
		values ('shard-pac', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-pac", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const p = await sql<{ id: string }>`
			insert into professionals (name) values ('Ludmilla') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Radiofrequência', 60, 30000) returning id
		`.execute(tx);
		const o = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents)
			values ('Peeling', 45, 20000) returning id
		`.execute(tx);
		return {
			p: p.rows[0]?.id as string,
			s: s.rows[0]?.id as string,
			o: o.rows[0]?.id as string,
		};
	});
	profissional = ids.p;
	servico = ids.s;
	outroServico = ids.o;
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

/**
 * Sem limpeza entre testes: atendimento consumido não pode ser apagado sem
 * devolver sessão, e prontuário já trava a exclusão. Cada teste tem a própria
 * cliente e o próprio horário.
 */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function cliente(tx: any, nome: string): Promise<string> {
	contador += 1;
	const { rows } = await sql<{ id: string }>`
		insert into clients (name) values (${`${nome} ${contador}`}) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/** Um atendimento já concluído, que é o único gatilho legítimo de consumo. */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function atender(tx: any, clientId: string, serviceId = servico): Promise<string> {
	contador += 1;
	const inicio = new Date(AGORA.getTime() - contador * 30 * 60_000);
	const fim = new Date(inicio.getTime() + 20 * 60_000);

	const ag = await sql<{ id: string }>`
		insert into appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
		values (${clientId}, ${profissional}, ${serviceId}, ${inicio}, ${fim}, 'confirmed')
		returning id
	`.execute(tx);

	const alvo = await lerParaConcluir(tx, ag.rows[0]?.id as string, profissional);
	if (!alvo) throw new Error("sem agendamento");
	const d = concluir(alvo, AGORA);
	if (!d.ok || "jaEstava" in d) throw new Error("esperava atendimento");
	return (await gravarAtendimento(tx, d.atendimento)).id;
}

describe("sessão baixa no atendimento, nunca na marcação", () => {
	it("não há caminho que consuma sem atendimento: a chave estrangeira recusa", async () => {
		/**
		 * O critério da tarefa. Não é disciplina de quem escreve o código — é
		 * que `package_consumptions.attendance_id` é obrigatório e referencia
		 * `attendances`. Um agendamento não é um atendimento.
		 */
		await expect(
			naClinica(async (tx) => {
				const c = await cliente(tx, "Marcou");
				const pac = await criarPacote(tx, {
					clientId: c,
					saleItemId: null,
					serviceId: servico,
					sessionsTotal: 10,
					expiresAt: null,
				});
				const ag = await sql<{ id: string }>`
					insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
					values (${c}, ${profissional}, ${servico},
					        ${AGORA}, ${new Date(AGORA.getTime() + 3_600_000)})
					returning id
				`.execute(tx);

				/** O id do agendamento, no lugar do atendimento. */
				await sql`
					insert into package_consumptions (package_id, attendance_id)
					values (${pac}, ${ag.rows[0]?.id})
				`.execute(tx);
			}),
		).rejects.toThrow(/attendance_id_fkey|violates foreign key/);
	});

	it("marcar como feito baixa uma sessão", async () => {
		const saldo = await naClinica(async (tx) => {
			const c = await cliente(tx, "Pacote");
			const pac = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 10,
				expiresAt: null,
			});
			const at = await atender(tx, c);
			await consumirSessao(tx, pac, at);
			return (await lerSaldos(tx, c))[0];
		});

		expect(saldo?.sessionsUsed).toBe(1);
		expect(saldo?.sessionsLeft).toBe(9);
	});

	it("o mesmo atendimento não gasta duas sessões", async () => {
		/**
		 * Salvar a anotação depois de já ter marcado feito passa pelo consumo de
		 * novo. A unicidade em `attendance_id` é o que impede cobrar duas.
		 */
		const { segunda, saldo } = await naClinica(async (tx) => {
			const c = await cliente(tx, "Toque duplo");
			const pac = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 5,
				expiresAt: null,
			});
			const at = await atender(tx, c);
			await consumirSessao(tx, pac, at);
			const segunda = await consumirSessao(tx, pac, at);
			return { segunda, saldo: (await lerSaldos(tx, c))[0] };
		});

		expect(segunda.consumiu).toBe(false);
		expect(!segunda.consumiu && segunda.motivo).toBe("ja_consumido");
		expect(saldo?.sessionsUsed).toBe(1);
	});

	it("pacote zerado recusa a décima primeira sessão", async () => {
		const { ultima, saldo } = await naClinica(async (tx) => {
			const c = await cliente(tx, "Zerou");
			const pac = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 2,
				expiresAt: null,
			});
			await consumirSessao(tx, pac, await atender(tx, c));
			await consumirSessao(tx, pac, await atender(tx, c));
			const ultima = await consumirSessao(tx, pac, await atender(tx, c));
			return { ultima, saldo: (await lerSaldos(tx, c))[0] };
		});

		expect(ultima.consumiu).toBe(false);
		expect(!ultima.consumiu && ultima.motivo).toBe("sem_saldo");
		expect(saldo?.sessionsLeft).toBe(0);
	});

	it("duas baixas simultâneas na última sessão: só uma passa", async () => {
		/**
		 * As duas leem saldo 1 antes de qualquer uma escrever. Checagem em
		 * código passaria nas duas; o `insert ... select` com a contagem dentro
		 * é o que fecha.
		 */
		const c = await naClinica((tx) => cliente(tx, "Corrida"));
		const pac = await naClinica((tx) =>
			criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 1,
				expiresAt: null,
			}),
		);
		const a1 = await naClinica((tx) => atender(tx, c));
		const a2 = await naClinica((tx) => atender(tx, c));

		let liberar!: () => void;
		const ambas = new Promise<void>((r) => {
			liberar = r;
		});
		let leram = 0;

		const bater = (at: string) =>
			naClinica(async (tx) => {
				await lerSaldos(tx, c);
				leram += 1;
				if (leram === 2) liberar();
				else await ambas;
				return consumirSessao(tx, pac, at);
			});

		const [r1, r2] = await Promise.all([bater(a1), bater(a2)]);
		expect([r1.consumiu, r2.consumiu].filter(Boolean)).toHaveLength(1);

		const saldo = (await naClinica((tx) => lerSaldos(tx, c)))[0];
		expect(saldo?.sessionsUsed).toBe(1);
	});

	it("devolver a sessão repõe o saldo", async () => {
		const saldo = await naClinica(async (tx) => {
			const c = await cliente(tx, "Devolve");
			const pac = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 3,
				expiresAt: null,
			});
			const at = await atender(tx, c);
			await consumirSessao(tx, pac, at);
			await devolverSessao(tx, at);
			return (await lerSaldos(tx, c))[0];
		});
		expect(saldo?.sessionsLeft).toBe(3);
	});
});

describe("qual pacote é escolhido, contra o banco", () => {
	it("o que vence primeiro, mesmo tendo sido comprado depois", async () => {
		const escolhido = await naClinica(async (tx) => {
			const c = await cliente(tx, "Dois pacotes");
			const semValidade = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 10,
				expiresAt: null,
			});
			const vence = await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 4,
				expiresAt: new Date("2026-10-01"),
			});
			const escolha = escolherPacote(await lerSaldos(tx, c), servico, AGORA);
			return { id: escolha.usa ? escolha.pacote.id : null, semValidade, vence };
		});

		expect(escolhido.id).toBe(escolhido.vence);
	});

	it("pacote de outro serviço não é escolhido", async () => {
		const usa = await naClinica(async (tx) => {
			const c = await cliente(tx, "Outro serviço");
			await criarPacote(tx, {
				clientId: c,
				saleItemId: null,
				serviceId: outroServico,
				sessionsTotal: 10,
				expiresAt: null,
			});
			return escolherPacote(await lerSaldos(tx, c), servico, AGORA).usa;
		});
		expect(usa).toBe(false);
	});
});

describe("o sinal que o motor lê", () => {
	it("queimando pacote e sem comprar aparece; quem compra não", async () => {
		/**
		 * O segundo critério da tarefa. A paridade completa com o protótipo é da
		 * Task 28; aqui o que se prova é que o dado sai do banco na forma que o
		 * sinal precisa — receita de 12 meses, dias sem comprar e sessões
		 * recentes, por cliente, numa consulta só.
		 */
		const { queimando, ativa } = await naClinica(async (tx) => {
			const queimando = await cliente(tx, "Queimando");
			const ativa = await cliente(tx, "Ativa");

			/** Comprou bem há muito tempo, e continua vindo gastar saldo. */
			await vender(tx, queimando, 900_000, new Date("2026-04-01T12:00:00Z"));
			const pac = await criarPacote(tx, {
				clientId: queimando,
				saleItemId: null,
				serviceId: servico,
				sessionsTotal: 20,
				expiresAt: null,
			});
			for (let i = 0; i < 6; i++) {
				await consumirSessao(tx, pac, await atender(tx, queimando));
			}

			/** Comprou ontem. */
			await vender(tx, ativa, 900_000, new Date("2026-08-31T12:00:00Z"));

			return { queimando, ativa };
		});

		const perfis = await naClinica((tx) => lerPerfisDeConsumo(tx, AGORA));
		const doQueimando = perfis.find((p) => p.clientId === queimando);
		const daAtiva = perfis.find((p) => p.clientId === ativa);

		expect(doQueimando?.sessoesRecentes).toBe(6);
		expect(doQueimando?.diasSemComprar).toBeGreaterThan(120);
		expect(daAtiva?.sessoesRecentes).toBe(0);
		expect(daAtiva?.diasSemComprar).toBe(1);

		/** Com o ciclo de compra vindo do histórico, o sinal fecha. */
		const comCiclo = [
			{ ...(doQueimando as NonNullable<typeof doQueimando>), cicloDeCompraDias: 30 },
			{ ...(daAtiva as NonNullable<typeof daAtiva>), cicloDeCompraDias: 30 },
		];

		expect(queimandoPacoteSemComprar(comCiclo).map((s) => s.clientId)).toEqual([queimando]);
		expect(pararamDeComprar(comCiclo).find((s) => s.clientId === ativa)?.parou).toBe(false);
	});

	it("venda cancelada não conta como compra recente", async () => {
		/**
		 * O perfil lê `sales_revenue`. Uma venda cancelada fazendo a cliente
		 * parecer ativa é como o sinal deixa de disparar para quem mais precisa.
		 */
		const c = await naClinica(async (tx) => {
			const c = await cliente(tx, "Cancelou");
			await vender(tx, c, 900_000, new Date("2026-04-01T12:00:00Z"));
			const recente = await vender(tx, c, 100_000, new Date("2026-08-31T12:00:00Z"));
			await sql`update sales set status = 'cancelled' where id = ${recente}`.execute(tx);
			return c;
		});

		const perfil = (await naClinica((tx) => lerPerfisDeConsumo(tx, AGORA))).find(
			(p) => p.clientId === c,
		);
		expect(perfil?.diasSemComprar).toBeGreaterThan(120);
	});
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function vender(tx: any, clientId: string, cents: number, quando: Date): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
		values (${clientId}, ${quando}, ${cents}, 0, ${cents})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}
