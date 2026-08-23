import { concluir, marcarFalta, prepararRegistro } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	gravarAtendimento,
	lerAtendimentoDoAgendamento,
	lerDiaDaProfissional,
	lerParaConcluir,
	marcarComoFalta,
	profissionalDoUsuario,
} from "./atendimento-repo";
import { gravarRegistro } from "./clinical-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O app da profissional contra o banco.
 *
 * Dois testes justificam o arquivo: o dia dela **não traz a agenda da colega**,
 * e dois toques no botão em requisições paralelas geram **um** atendimento.
 * Nenhum dos dois é observável sem banco.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_pro";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let lud: string;
let taina: string;
let servico: string;
const USUARIO_DA_LUD = "11111111-1111-1111-1111-111111111111";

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
		values ('shard-pro', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-pro", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const a = await sql<{ id: string }>`
			insert into professionals (name, user_id) values ('Ludmilla', ${USUARIO_DA_LUD})
			returning id
		`.execute(tx);
		const b = await sql<{ id: string }>`
			insert into professionals (name) values ('Tainá') returning id
		`.execute(tx);
		const s = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents, category)
			values ('Toxina Botulínica', 60, 120000, 'Toxina Botulínica') returning id
		`.execute(tx);
		return { a: a.rows[0]?.id as string, b: b.rows[0]?.id as string, s: s.rows[0]?.id as string };
	});
	lud = ids.a;
	taina = ids.b;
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

/**
 * Não há limpeza entre os testes, e a razão é uma propriedade do produto:
 * **um atendimento documentado não pode ser apagado**. `clinical_records`
 * referencia `attendances` e recusa `delete`, então a linha do atendimento
 * fica presa — que é exatamente o que se quer de prontuário. Cada teste cria
 * a própria cliente e conta só o que é dela.
 */

/** Ontem: já passou, então o botão de concluir vale. */
const ONTEM = new Date(Date.now() - 24 * 60 * 60 * 1000);

interface Marcado {
	agendamentoId: string;
	clientId: string;
}

/**
 * Cada teste tem a própria cliente, com nome único — é o que substitui a
 * limpeza entre testes.
 */
let contadorDeClientes = 0;

/**
 * Cada agendamento em um horário próprio.
 *
 * Sem isto a trava de sobreposição do banco recusa o segundo — o que é a trava
 * funcionando, e não um problema do teste. Quinze minutos de espaçamento
 * mantêm todos dentro da mesma janela de leitura.
 */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function agendar(tx: any, nome: string, prof: string): Promise<Marcado> {
	contadorDeClientes += 1;
	const inicio = new Date(ONTEM.getTime() + contadorDeClientes * 15 * 60_000);
	const fim = new Date(inicio.getTime() + 10 * 60_000);

	const c = await sql<{ id: string }>`
		insert into clients (name) values (${`${nome} ${contadorDeClientes}`}) returning id
	`.execute(tx);
	const clientId = c.rows[0]?.id as string;
	const { rows } = await sql<{ id: string }>`
		insert into appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
		values (${clientId}, ${prof}, ${servico}, ${inicio}, ${fim}, 'confirmed')
		returning id
	`.execute(tx);
	return { agendamentoId: rows[0]?.id as string, clientId };
}

describe("o dia é da profissional, não da clínica", () => {
	it("a agenda da colega não aparece", async () => {
		/**
		 * O filtro é no SQL. Trazer o dia inteiro para esconder na tela é como
		 * um bug de renderização vira vazamento entre colegas.
		 */
		const { dela, daColega } = await naClinica(async (tx) => {
			const minha = await agendar(tx, "Cliente da Lud", lud);
			const outra = await agendar(tx, "Cliente da Tainá", taina);
			const dia = await lerDiaDaProfissional(tx, lud, umDiaAntes(), umDiaDepois());
			return {
				dela: dia.some((l) => l.clientId === minha.clientId),
				daColega: dia.some((l) => l.clientId === outra.clientId),
			};
		});

		expect(dela).toBe(true);
		expect(daColega).toBe(false);
	});

	it("cancelado e remarcado não entram na lista", async () => {
		const { cancelada, ativa } = await naClinica(async (tx) => {
			const a = await agendar(tx, "Cancelou", lud);
			await sql`update appointments set status = 'cancelled' where id = ${a.agendamentoId}`.execute(
				tx,
			);
			const b = await agendar(tx, "Vem", lud);
			const dia = await lerDiaDaProfissional(tx, lud, umDiaAntes(), umDiaDepois());
			return {
				cancelada: dia.some((l) => l.clientId === a.clientId),
				ativa: dia.some((l) => l.clientId === b.clientId),
			};
		});
		expect(cancelada).toBe(false);
		expect(ativa).toBe(true);
	});

	it("a categoria vem junto, para a tela escolher o modelo do prontuário", async () => {
		const dia = await naClinica(async (tx) => {
			const m = await agendar(tx, "Cliente", lud);
			return diaDela(tx, lud, m.clientId);
		});
		expect(dia[0]?.categoria).toBe("Toxina Botulínica");
	});

	it("o usuário da Ludmilla resolve para a profissional Ludmilla", async () => {
		expect(await naClinica((tx) => profissionalDoUsuario(tx, USUARIO_DA_LUD))).toBe(lud);
	});

	it("usuário que não é profissional resolve para nulo", async () => {
		const outro = "22222222-2222-2222-2222-222222222222";
		expect(await naClinica((tx) => profissionalDoUsuario(tx, outro))).toBeNull();
	});

	it("profissional desativada não resolve", async () => {
		/** Quem saiu da clínica ainda tem histórico e não pode ter agenda. */
		const r = await naClinica(async (tx) => {
			await sql`update professionals set active = false where id = ${lud}`.execute(tx);
			const v = await profissionalDoUsuario(tx, USUARIO_DA_LUD);
			await sql`update professionals set active = true where id = ${lud}`.execute(tx);
			return v;
		});
		expect(r).toBeNull();
	});
});

describe("marcar como feito", () => {
	it("escreve a linha de attendances que o motor lê", async () => {
		const { antes, depois, status } = await naClinica(async (tx) => {
			const m = await agendar(tx, "Cliente", lud);
			const antes = await contarAtendimentos(tx, m.clientId);
			const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
			if (!alvo) throw new Error("sem agendamento");
			const decisao = concluir(alvo, new Date());
			if (!decisao.ok || "jaEstava" in decisao) throw new Error("esperava atendimento");
			await gravarAtendimento(tx, decisao.atendimento);
			const s = await sql<{ status: string }>`
				select status from appointments where id = ${m.agendamentoId}
			`.execute(tx);
			return {
				antes,
				depois: await contarAtendimentos(tx, m.clientId),
				status: s.rows[0]?.status,
			};
		});

		expect(antes).toBe(0);
		expect(depois).toBe(1);
		expect(status).toBe("attended");
	});

	it("dois toques em paralelo geram um atendimento só", async () => {
		/**
		 * A corrida de verdade, com barreira: **as duas transações leem antes de
		 * qualquer uma escrever**. É o único jeito de reproduzir o caso — sem a
		 * barreira, a segunda encontra o atendimento já gravado e nem tenta
		 * inserir, e o teste fica verde mesmo com a trava do banco removida.
		 *
		 * Quem resolve é a unicidade em `appointment_id`. Duas sessões
		 * descontadas do pacote da cliente é o estrago que ela evita.
		 */
		const m = await naClinica((tx) => agendar(tx, "Toque duplo", lud));

		let liberar!: () => void;
		const ambasLeram = new Promise<void>((r) => {
			liberar = r;
		});
		let leram = 0;

		const bater = () =>
			naClinica(async (tx) => {
				const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
				if (!alvo) throw new Error("sem agendamento");

				leram += 1;
				if (leram === 2) liberar();
				else await ambasLeram;

				const d = concluir(alvo, new Date());
				if (!d.ok || "jaEstava" in d) return;
				await gravarAtendimento(tx, d.atendimento);
			});

		await Promise.all([bater(), bater()]);

		expect(await naClinica((tx) => contarAtendimentos(tx, m.clientId))).toBe(1);
	});

	it("o agendamento de outra profissional não é encontrado", async () => {
		/**
		 * A defesa é "não aparece", não "não pode". Um id adivinhado no
		 * formulário simplesmente não casa com a consulta.
		 */
		const alvo = await naClinica(async (tx) => {
			const m = await agendar(tx, "Cliente da Tainá", taina);
			return lerParaConcluir(tx, m.agendamentoId, lud);
		});
		expect(alvo).toBeNull();
	});

	it("falta não gera atendimento", async () => {
		const n = await naClinica(async (tx) => {
			const m = await agendar(tx, "Faltou", lud);
			const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
			if (!alvo) throw new Error("sem agendamento");
			const d = marcarFalta(alvo, new Date());
			expect(d.ok).toBe(true);
			await marcarComoFalta(tx, m.agendamentoId);
			return contarAtendimentos(tx, m.clientId);
		});
		expect(n).toBe(0);
	});
});

describe("o prontuário fecha o ciclo", () => {
	it("o registro clínico aparece na lista do dia", async () => {
		const dia = await naClinica(async (tx) => {
			const m = await agendar(tx, "Com anotação", lud);
			const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
			if (!alvo) throw new Error("sem agendamento");
			const d = concluir(alvo, new Date());
			if (!d.ok || "jaEstava" in d) throw new Error("esperava atendimento");
			const at = await gravarAtendimento(tx, d.atendimento);

			const reg = prepararRegistro({
				clientId: alvo.clientId,
				attendanceId: at.id,
				authorId: lud,
				template: "injetavel",
				campos: {
					produto: "Botox 100U",
					lote: "L-4210",
					validade: "2027-03-01",
					quantidade: 20,
				},
			});
			if (!reg.ok) throw new Error("corpo inválido");
			await gravarRegistro(tx, reg.registro);

			return diaDela(tx, lud, m.clientId);
		});

		expect(dia[0]?.jaConcluido).toBe(true);
		expect(dia[0]?.temProntuario).toBe(true);
	});

	it("feito sem anotação aparece como pendência, não como pronto", async () => {
		/**
		 * Ela marca feito na hora e escreve depois. Mostrar os dois estados
		 * como "feito" esconderia a pendência que precisa ser vista antes de o
		 * dia acabar.
		 */
		const dia = await naClinica(async (tx) => {
			const m = await agendar(tx, "Sem anotação", lud);
			const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
			if (!alvo) throw new Error("sem agendamento");
			const d = concluir(alvo, new Date());
			if (!d.ok || "jaEstava" in d) throw new Error("esperava atendimento");
			await gravarAtendimento(tx, d.atendimento);
			return diaDela(tx, lud, m.clientId);
		});

		expect(dia[0]?.jaConcluido).toBe(true);
		expect(dia[0]?.temProntuario).toBe(false);
	});

	it("o atendimento já gravado é reencontrado pelo agendamento", async () => {
		const { criado, lido } = await naClinica(async (tx) => {
			const m = await agendar(tx, "Reencontro", lud);
			const alvo = await lerParaConcluir(tx, m.agendamentoId, lud);
			if (!alvo) throw new Error("sem agendamento");
			const d = concluir(alvo, new Date());
			if (!d.ok || "jaEstava" in d) throw new Error("esperava atendimento");
			const at = await gravarAtendimento(tx, d.atendimento);
			return { criado: at.id, lido: await lerAtendimentoDoAgendamento(tx, m.agendamentoId) };
		});
		expect(lido).toBe(criado);
	});
});

function umDiaAntes(): Date {
	return new Date(ONTEM.getTime() - 12 * 60 * 60 * 1000);
}
function umDiaDepois(): Date {
	return new Date(ONTEM.getTime() + 12 * 60 * 60 * 1000);
}

/** Atendimentos de uma cliente. Escopo por cliente substitui a limpeza. */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function contarAtendimentos(tx: any, clientId: string): Promise<number> {
	const { rows } = await sql<{ n: string }>`
		select count(*) as n from attendances where client_id = ${clientId}
	`.execute(tx);
	return Number(rows[0]?.n ?? 0);
}

/** O dia da profissional, só as linhas desta cliente. */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function diaDela(tx: any, prof: string, clientId: string) {
	const dia = await lerDiaDaProfissional(tx, prof, umDiaAntes(), umDiaDepois());
	return dia.filter((l) => l.clientId === clientId);
}
