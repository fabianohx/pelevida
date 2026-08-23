import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	agendaDeHoje,
	aplicarRemarcacao,
	gastoDaCliente,
	proporRemarcacao,
	receitaDoMesCorrente,
} from "./atalho-repo";
import { lerFatosDaCliente, lerGradeDeClientes } from "./grade-repo";
import { fatosDoMes } from "./narrativa-repo";
import {
	atendimentosPorBalde,
	consumoDeServicos,
	rankingDeProfissionais,
	receitaPorBalde,
} from "./painel-dados";
import { gravarPainel, lerPainel } from "./painel-repo";
import { gravarPreferencia, lerPreferencia } from "./preferencias";
import { ensureTemplate, provisionTenant } from "./provision";
import { lerRadar } from "./radar-repo";

/**
 * A grade contra o banco.
 *
 * O teste que justifica o arquivo é o do critério: **a coluna Sinal é a mesma
 * conta do Radar, sem o teto de cinco cards**. O Radar mostra o que cabe numa
 * manhã; a grade mostra tudo — e as duas leem a mesma tabela, porque duas
 * contas dariam dois números para a mesma cliente.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_grade";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let usuario: string;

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
		values ('shard-grade', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-grade", { control, shardFor: () => shard })
	).schema;

	const u = await sql<{ id: string }>`
		insert into users (email, password_hash, name)
		values ('grade@exemplo.test', 'x', 'Dona') returning id
	`.execute(control);
	usuario = u.rows[0]?.id as string;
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
		await sql`delete from dashboard_widgets`.execute(tx);
		await sql`delete from memberships`.execute(tx);
		await sql`delete from plans`.execute(tx);
		await sql`delete from attendances`.execute(tx);
		await sql`delete from appointments`.execute(tx);
		await sql`delete from messages`.execute(tx);
		await sql`delete from opportunities`.execute(tx);
		await sql`delete from sales`.execute(tx);
		await sql`delete from clients`.execute(tx);
	});
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function cliente(tx: any, nome: string): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into clients (name, consent_contact) values (${nome}, true) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

async function oportunidade(
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	tx: any,
	clientId: string,
	valorCents: number,
	rota: "radar" | "autopilot" | "held",
	especie = "lapsed",
): Promise<void> {
	await sql`
		insert into opportunities
			(client_id, kind, expected_value_cents, score_cents, return_probability, evidence,
			 route, route_reason, detected_on, status)
		values (${clientId}, ${especie}, ${valorCents}, ${valorCents}, 0.4, '{}'::jsonb, ${rota},
		        'teste', current_date, 'open')
	`.execute(tx);
}

describe("o Sinal é a conta do Radar sem o teto", () => {
	/**
	 * O critério, literal. Oito oportunidades abertas, cinco no Radar. O Radar
	 * mostra cinco; a grade mostra sinal para as oito. Refazer a pontuação na
	 * grade daria uma segunda versão da conta — e a segunda é sempre a que
	 * diverge.
	 */
	it("oito oportunidades abertas, cinco cards, oito sinais", async () => {
		await naClinica(async (tx) => {
			for (let i = 0; i < 8; i++) {
				const id = await cliente(tx, `Cliente ${String(i).padStart(2, "0")}`);
				await oportunidade(tx, id, (8 - i) * 10_000, i < 5 ? "radar" : "held");
			}
		});

		const cards = await naClinica((tx) => lerRadar(tx));
		const grade = await naClinica((tx) => lerGradeDeClientes(tx));

		expect(cards).toHaveLength(5);
		expect(grade).toHaveLength(8);
		expect(grade.filter((l) => l.sinal !== null)).toHaveLength(8);
	});

	/** O valor da grade é o mesmo do card, não um recalculado por perto. */
	it("o valor do sinal é o mesmo que o card mostra", async () => {
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await oportunidade(tx, c, 137_00, "radar");
			return c;
		});

		const card = (await naClinica((tx) => lerRadar(tx))).find((c) => c.clientId === id);
		const linha = (await naClinica((tx) => lerGradeDeClientes(tx))).find((l) => l.id === id);

		expect(linha?.sinalValorCents).toBe(card?.valorEsperadoCents);
		expect(linha?.sinalProbabilidade).toBe(card?.probabilidade);
	});

	/**
	 * Quem tem várias oportunidades abertas mostra a de maior valor, não a
	 * última. Espécies diferentes de propósito: o banco só aceita uma
	 * oportunidade por cliente, espécie e dia — duas iguais no mesmo dia seriam
	 * a mesma detecção contada duas vezes.
	 */
	it("mostra a oportunidade mais valiosa da cliente", async () => {
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await oportunidade(tx, c, 20_000, "held", "birthday");
			await oportunidade(tx, c, 90_000, "held", "return_due");
			await oportunidade(tx, c, 50_000, "held", "lapsed");
			return c;
		});

		const linha = (await naClinica((tx) => lerGradeDeClientes(tx))).find((l) => l.id === id);
		expect(linha?.sinalValorCents).toBe(90_000);
	});

	it("oportunidade resolvida não é mais sinal", async () => {
		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await oportunidade(tx, c, 90_000, "radar");
			await sql`update opportunities set status = 'approved'`.execute(tx);
		});

		const grade = await naClinica((tx) => lerGradeDeClientes(tx));
		expect(grade[0]?.sinal).toBeNull();
	});
});

describe("os números da linha", () => {
	/**
	 * Venda cancelada não é gasto da cliente. A grade é uma das telas em que
	 * esse número vira decisão de preço, e por isso ela lê `sales_revenue`.
	 */
	it("venda cancelada fica fora do gasto e do ticket", async () => {
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
				values (${c}, now(), 40000, 0, 40000)
			`.execute(tx);
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, status)
				values (${c}, now(), 100000, 0, 100000, 'cancelled')
			`.execute(tx);
			return c;
		});

		const linha = (await naClinica((tx) => lerGradeDeClientes(tx))).find((l) => l.id === id);
		expect(linha?.gastoCents).toBe(40_000);
		/** Ticket é gasto ÷ vendas que contam, e a cancelada não conta nem no divisor. */
		expect(linha?.ticketCents).toBe(40_000);
	});

	it("cliente sem nada aparece zerada, não some", async () => {
		await naClinica((tx) => cliente(tx, "Nova"));

		const grade = await naClinica((tx) => lerGradeDeClientes(tx));
		expect(grade).toHaveLength(1);
		expect(grade[0]).toMatchObject({
			visitas: 0,
			ultimaVisita: null,
			gastoCents: 0,
			ticketCents: 0,
			sinal: null,
		});
	});

	/** Anonimizada saiu do sistema como pessoa. Ela não é linha de grade. */
	it("cliente anonimizada não aparece", async () => {
		await naClinica(async (tx) => {
			await cliente(tx, "Marina");
			await sql`update clients set anonymized_at = now()`.execute(tx);
		});

		expect(await naClinica((tx) => lerGradeDeClientes(tx))).toHaveLength(0);
	});
});

describe("a preferência de tela", () => {
	it("volta como foi gravada", async () => {
		await gravarPreferencia(usuario, "grade.clientes", { colunas: { cpf: false } });
		expect(await lerPreferencia(usuario, "grade.clientes")).toEqual({ colunas: { cpf: false } });
	});

	it("gravar de novo substitui, não duplica", async () => {
		await gravarPreferencia(usuario, "grade.clientes", { colunas: { cpf: false } });
		await gravarPreferencia(usuario, "grade.clientes", { colunas: { cpf: true } });

		expect(await lerPreferencia(usuario, "grade.clientes")).toEqual({ colunas: { cpf: true } });
	});

	/** Quem nunca mexeu na tela lê `null`, e a tela usa o padrão. */
	it("quem nunca gravou lê nulo", async () => {
		expect(await lerPreferencia(usuario, "grade.inexistente")).toBeNull();
	});

	/**
	 * A preferência é da pessoa. Duas pessoas na mesma clínica escolhem colunas
	 * diferentes, e nenhuma sobrescreve a outra.
	 */
	it("uma pessoa não sobrescreve a preferência da outra", async () => {
		const outra = (
			await sql<{ id: string }>`
				insert into users (email, password_hash, name)
				values ('outra@exemplo.test', 'x', 'Outra')
				on conflict (email) do update set name = excluded.name
				returning id
			`.execute(control)
		).rows[0]?.id as string;

		await gravarPreferencia(usuario, "grade.clientes", { colunas: { cpf: false } });
		await gravarPreferencia(outra, "grade.clientes", { colunas: { cpf: true } });

		expect(await lerPreferencia(usuario, "grade.clientes")).toEqual({ colunas: { cpf: false } });
		expect(await lerPreferencia(outra, "grade.clientes")).toEqual({ colunas: { cpf: true } });
	});
});

describe("os fatos da ficha", () => {
	/**
	 * Fatos crus, não estatísticas: o repositório traz datas, centavos e
	 * contagens; a aritmética é do domínio. É o que permite testar a régua sem
	 * banco — e é onde as armadilhas moram.
	 */
	it("traz visitas em ordem, dinheiro sem cancelada e faltas", async () => {
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			const { rows } = await sql<{ id: string }>`
				insert into professionals (name) values ('Dra. Ana') returning id
			`.execute(tx);
			const prof = rows[0]?.id as string;
			const serv = (
				await sql<{ id: string }>`
					insert into services (name, duration_minutes, price_cents)
					values ('Botox', 60, 90000) returning id
				`.execute(tx)
			).rows[0]?.id as string;

			for (const dia of ["2026-03-02", "2026-01-10", "2026-02-14"]) {
				await sql`
					insert into attendances (client_id, professional_id, service_id, performed_at)
					values (${c}, ${prof}, ${serv}, ${`${dia}T14:00:00Z`})
				`.execute(tx);
			}

			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
				values (${c}, now(), 90000, 0, 90000)
			`.execute(tx);
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, status)
				values (${c}, now(), 50000, 0, 50000, 'cancelled')
			`.execute(tx);

			/**
			 * Horários distintos: o banco recusa dois agendamentos sobrepostos
			 * para a mesma profissional, e é assim que ele impede a agenda dupla.
			 */
			for (const [i, st] of ["attended", "attended", "no_show"].entries()) {
				await sql`
					insert into appointments
						(client_id, professional_id, service_id, starts_at, ends_at, status)
					values (${c}, ${prof}, ${serv},
					        now() - make_interval(days => ${10 + i}),
					        now() - make_interval(days => ${10 + i}) + interval '1 hour',
					        ${st}::appointment_status)
				`.execute(tx);
			}

			return c;
		});

		const f = await naClinica((tx) => lerFatosDaCliente(tx, id));

		/** Em ordem, e é o que o cálculo de intervalo assume. */
		expect(f?.visitas).toEqual(["2026-01-10", "2026-02-14", "2026-03-02"]);
		expect(f?.gastoCents).toBe(90_000);
		expect(f?.vendas).toBe(1);
		expect(f?.agendamentos).toBe(3);
		expect(f?.faltas).toBe(1);
	});

	/**
	 * Só horário que a cliente tinha para cumprir entra na conta de falta.
	 * Cancelado com aviso não é falta — contá-lo puniria quem avisou.
	 */
	it("horário cancelado não conta como falta nem como marcado", async () => {
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			const prof = (
				await sql<{ id: string }>`
					insert into professionals (name) values ('Dra. Ana') returning id
				`.execute(tx)
			).rows[0]?.id as string;
			const serv = (
				await sql<{ id: string }>`
					insert into services (name, duration_minutes, price_cents)
					values ('Botox', 60, 90000) returning id
				`.execute(tx)
			).rows[0]?.id as string;

			for (const [i, st] of ["attended", "cancelled", "scheduled"].entries()) {
				await sql`
					insert into appointments
						(client_id, professional_id, service_id, starts_at, ends_at, status)
					values (${c}, ${prof}, ${serv},
					        now() + make_interval(days => ${1 + i}),
					        now() + make_interval(days => ${1 + i}) + interval '1 hour',
					        ${st}::appointment_status)
				`.execute(tx);
			}
			return c;
		});

		const f = await naClinica((tx) => lerFatosDaCliente(tx, id));
		expect(f?.agendamentos).toBe(1);
		expect(f?.faltas).toBe(0);
	});

	it("a chance de voltar vem da oportunidade aberta, ou é nula", async () => {
		const id = await naClinica((tx) => cliente(tx, "Marina"));
		expect((await naClinica((tx) => lerFatosDaCliente(tx, id)))?.probabilidadeDeRetorno).toBeNull();

		await naClinica((tx) => oportunidade(tx, id, 90_000, "radar"));
		const f = await naClinica((tx) => lerFatosDaCliente(tx, id));
		expect(f?.probabilidadeDeRetorno).toBeCloseTo(0.4, 3);
		/** Clínica nova não tem histórico: o número vem do prior, e a tela dirá isso. */
		expect(f?.baseadaEmDadoLocal).toBe(false);
	});

	it("cliente que não existe devolve nulo em vez de uma ficha vazia", async () => {
		const f = await naClinica((tx) =>
			lerFatosDaCliente(tx, "00000000-0000-0000-0000-000000000000"),
		);
		expect(f).toBeNull();
	});
});

describe("o painel da clínica", () => {
	/** Por clínica, não por pessoa: todo mundo vê o mesmo número na segunda. */
	it("volta na ordem em que foi montado", async () => {
		await naClinica((tx) =>
			gravarPainel(tx, [
				{ id: "servicos", posicao: 0, agrupamento: "dia", janela: "90d" },
				{ id: "receita", posicao: 1, agrupamento: "mes", janela: "12m" },
			]),
		);

		const p = await naClinica((tx) => lerPainel(tx));
		expect(p.map((w) => w.id)).toEqual(["servicos", "receita"]);
		expect(p[1]).toMatchObject({ agrupamento: "mes", janela: "12m" });
	});

	/**
	 * Reordenar troca duas posições, e as duas passam pelo mesmo número no meio
	 * do caminho. Com `update` linha a linha isso esbarraria na restrição de
	 * posição única — por isso a gravação apaga e reinsere.
	 */
	it("trocar dois de lugar não esbarra na posição única", async () => {
		await naClinica((tx) =>
			gravarPainel(tx, [
				{ id: "receita", posicao: 0, agrupamento: "dia", janela: "30d" },
				{ id: "atendimentos", posicao: 1, agrupamento: "dia", janela: "30d" },
			]),
		);

		await naClinica((tx) =>
			gravarPainel(tx, [
				{ id: "atendimentos", posicao: 0, agrupamento: "dia", janela: "30d" },
				{ id: "receita", posicao: 1, agrupamento: "dia", janela: "30d" },
			]),
		);

		expect((await naClinica((tx) => lerPainel(tx))).map((w) => w.id)).toEqual([
			"atendimentos",
			"receita",
		]);
	});

	it("o banco recusa agrupamento e janela que não existem", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into dashboard_widgets (catalog_id, position, grouping, period)
					values ('receita', 0, 'trimestre', '30d')
				`.execute(tx),
			),
		).rejects.toThrow(/dashboard_grouping_known/);

		await expect(
			naClinica((tx) =>
				sql`
					insert into dashboard_widgets (catalog_id, position, grouping, period)
					values ('receita', 0, 'dia', '300anos')
				`.execute(tx),
			),
		).rejects.toThrow(/dashboard_period_known/);
	});

	it("painel vazio é painel vazio", async () => {
		await naClinica((tx) =>
			gravarPainel(tx, [{ id: "receita", posicao: 0, agrupamento: "dia", janela: "30d" }]),
		);
		await naClinica((tx) => gravarPainel(tx, []));
		expect(await naClinica((tx) => lerPainel(tx))).toEqual([]);
	});
});

describe("as séries do painel", () => {
	/**
	 * Dia sem venda entra como zero. Um gráfico que pula o domingo desenha uma
	 * semana de seis dias, e a clínica compara semanas de tamanhos diferentes
	 * sem perceber.
	 */
	it("dia sem venda vira zero, não some", async () => {
		const inicio = new Date("2026-06-01T00:00:00Z");
		const fim = new Date("2026-06-06T00:00:00Z");

		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			for (const dia of ["2026-06-01", "2026-06-04"]) {
				await sql`
					insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
					values (${c}, ${`${dia}T14:00:00Z`}, 10000, 0, 10000)
				`.execute(tx);
			}
		});

		const serie = await naClinica((tx) => receitaPorBalde(tx, inicio, fim, "dia"));

		expect(serie).toHaveLength(5);
		expect(serie.map((p) => p.valor)).toEqual([10_000, 0, 0, 10_000, 0]);
	});

	it("venda cancelada não entra na série", async () => {
		const inicio = new Date("2026-06-01T00:00:00Z");
		const fim = new Date("2026-06-03T00:00:00Z");

		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, status)
				values (${c}, '2026-06-01T14:00:00Z', 90000, 0, 90000, 'cancelled')
			`.execute(tx);
		});

		const serie = await naClinica((tx) => receitaPorBalde(tx, inicio, fim, "dia"));
		expect(serie.map((p) => p.valor)).toEqual([0, 0]);
	});

	it("agrupa por mês quando pedido", async () => {
		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			for (const dia of ["2026-04-10", "2026-04-20", "2026-06-01"]) {
				await sql`
					insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
					values (${c}, ${`${dia}T14:00:00Z`}, 10000, 0, 10000)
				`.execute(tx);
			}
		});

		const serie = await naClinica((tx) =>
			receitaPorBalde(
				tx,
				new Date("2026-04-01T00:00:00Z"),
				new Date("2026-07-01T00:00:00Z"),
				"mes",
			),
		);

		expect(serie.map((p) => p.rotulo)).toEqual(["04/26", "05/26", "06/26"]);
		expect(serie.map((p) => p.valor)).toEqual([20_000, 0, 10_000]);
	});

	it("período sem nada nenhum devolve os baldes zerados", async () => {
		const serie = await naClinica((tx) =>
			atendimentosPorBalde(
				tx,
				new Date("2026-06-01T00:00:00Z"),
				new Date("2026-06-04T00:00:00Z"),
				"dia",
			),
		);
		expect(serie).toHaveLength(3);
		expect(serie.every((p) => p.valor === 0)).toBe(true);
	});
});

describe("os relatórios", () => {
	const inicio = new Date("2026-06-01T00:00:00Z");
	const fim = new Date("2026-07-01T00:00:00Z");

	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	async function cenario(tx: any) {
		const c = await cliente(tx, "Marina");
		const prof = (
			await sql<{ id: string }>`
				insert into professionals (name) values ('Dra. Ana') returning id
			`.execute(tx)
		).rows[0]?.id as string;
		const serv = (
			await sql<{ id: string }>`
				insert into services (name, duration_minutes, price_cents)
				values ('Botox', 60, 90000) returning id
			`.execute(tx)
		).rows[0]?.id as string;
		return { c, prof, serv };
	}

	/**
	 * O par que a clínica confunde: um pacote de dez é **uma** venda e **dez**
	 * sessões. O relatório mostra os dois lado a lado para a confusão não
	 * acontecer em silêncio.
	 */
	it("realizadas e vendidas são contadas separado", async () => {
		await naClinica(async (tx) => {
			const { c, prof, serv } = await cenario(tx);

			const venda = (
				await sql<{ id: string }>`
					insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, sold_by)
					values (${c}, '2026-06-02T14:00:00Z', 90000, 0, 90000, ${prof})
					returning id
				`.execute(tx)
			).rows[0]?.id as string;
			await sql`
				insert into sale_items (sale_id, kind, description, quantity, unit_cents, net_cents)
				values (${venda}, 'service', 'Botox', 1, 90000, 90000)
			`.execute(tx);

			/** Quatro sessões realizadas contra uma venda: o resto é pacote. */
			for (let i = 0; i < 4; i++) {
				await sql`
					insert into attendances (client_id, professional_id, service_id, performed_at)
					values (${c}, ${prof}, ${serv}, ${`2026-06-${String(10 + i).padStart(2, "0")}T14:00:00Z`})
				`.execute(tx);
			}
		});

		const consumo = await naClinica((tx) => consumoDeServicos(tx, inicio, fim));
		const botox = consumo.find((x) => x.descricao === "Botox");

		expect(botox?.realizadas).toBe(4);
		expect(botox?.vendidas).toBe(1);
		expect(botox?.liquidoCents).toBe(90_000);
	});

	/** Serviço vendido e ainda não realizado não pode sumir do relatório. */
	it("vendido sem realizar aparece com zero realizadas", async () => {
		await naClinica(async (tx) => {
			const { c, prof } = await cenario(tx);
			const venda = (
				await sql<{ id: string }>`
					insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, sold_by)
					values (${c}, '2026-06-02T14:00:00Z', 50000, 0, 50000, ${prof})
					returning id
				`.execute(tx)
			).rows[0]?.id as string;
			await sql`
				insert into sale_items (sale_id, kind, description, quantity, unit_cents, net_cents)
				values (${venda}, 'service', 'Peeling', 1, 50000, 50000)
			`.execute(tx);
		});

		const consumo = await naClinica((tx) => consumoDeServicos(tx, inicio, fim));
		expect(consumo.find((x) => x.descricao === "Peeling")).toMatchObject({
			realizadas: 0,
			vendidas: 1,
		});
	});

	/** E o realizado sem venda no período — o pacote de mês passado — também. */
	it("realizado sem venda aparece com zero vendidas", async () => {
		await naClinica(async (tx) => {
			const { c, prof, serv } = await cenario(tx);
			await sql`
				insert into attendances (client_id, professional_id, service_id, performed_at)
				values (${c}, ${prof}, ${serv}, '2026-06-15T14:00:00Z')
			`.execute(tx);
		});

		const consumo = await naClinica((tx) => consumoDeServicos(tx, inicio, fim));
		expect(consumo.find((x) => x.descricao === "Botox")).toMatchObject({
			realizadas: 1,
			vendidas: 0,
			liquidoCents: 0,
		});
	});

	it("o ranking traz receita e atendimento como colunas separadas", async () => {
		await naClinica(async (tx) => {
			const { c, prof, serv } = await cenario(tx);
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, sold_by)
				values (${c}, '2026-06-02T14:00:00Z', 90000, 0, 90000, ${prof})
			`.execute(tx);
			await sql`
				insert into attendances (client_id, professional_id, service_id, performed_at)
				values (${c}, ${prof}, ${serv}, '2026-06-11T14:00:00Z')
			`.execute(tx);
		});

		const ranking = await naClinica((tx) => rankingDeProfissionais(tx, inicio, fim));
		expect(ranking).toHaveLength(1);
		expect(ranking[0]).toMatchObject({ liquidoCents: 90_000, vendas: 1, atendimentos: 1 });
	});

	/** Quem não fez nada no período não ocupa linha do ranking. */
	it("profissional sem movimento não aparece", async () => {
		await naClinica((tx) => cenario(tx));
		expect(await naClinica((tx) => rankingDeProfissionais(tx, inicio, fim))).toHaveLength(0);
	});

	it("venda cancelada não entra no ranking nem no consumo", async () => {
		await naClinica(async (tx) => {
			const { c, prof } = await cenario(tx);
			const venda = (
				await sql<{ id: string }>`
					insert into sales
						(client_id, sold_at, gross_cents, discount_cents, net_cents, sold_by, status)
					values (${c}, '2026-06-02T14:00:00Z', 90000, 0, 90000, ${prof}, 'cancelled')
					returning id
				`.execute(tx)
			).rows[0]?.id as string;
			await sql`
				insert into sale_items (sale_id, kind, description, quantity, unit_cents, net_cents)
				values (${venda}, 'service', 'Botox', 1, 90000, 90000)
			`.execute(tx);
		});

		expect(await naClinica((tx) => rankingDeProfissionais(tx, inicio, fim))).toHaveLength(0);
		expect(await naClinica((tx) => consumoDeServicos(tx, inicio, fim))).toHaveLength(0);
	});
});

describe("os fatos do mês", () => {
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	async function vender(tx: any, clientId: string, quando: string, cents: number) {
		await sql`
			insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
			values (${clientId}, ${quando}, ${cents}, 0, ${cents})
		`.execute(tx);
	}

	it("compara o mês com o anterior", async () => {
		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await vender(tx, c, "2026-06-10T14:00:00Z", 100_000);
			await vender(tx, c, "2026-07-10T14:00:00Z", 60_000);
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		expect(f.receitaCents).toBe(60_000);
		expect(f.receitaAnteriorCents).toBe(100_000);
	});

	/** Janeiro compara com dezembro do ano anterior; é onde a conta de mês erra. */
	it("janeiro olha para dezembro do ano passado", async () => {
		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await vender(tx, c, "2025-12-20T14:00:00Z", 90_000);
			await vender(tx, c, "2026-01-05T14:00:00Z", 10_000);
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-01"));
		expect(f.receitaAnteriorCents).toBe(90_000);
		expect(f.receitaCents).toBe(10_000);
	});

	/**
	 * A causa que o critério pede pelo nome: quantos clientes de plano não
	 * renovaram, e quanto isso custa por mês.
	 */
	it("conta os planos cancelados no mês, pela mensalidade congelada", async () => {
		await naClinica(async (tx) => {
			const plano = (
				await sql<{ id: string }>`
					insert into plans (name, monthly_cents, credit_cents, validity_months)
					values ('Mensal', 20000, 25000, 12) returning id
				`.execute(tx)
			).rows[0]?.id as string;

			for (const nome of ["Ana", "Bia", "Cris"]) {
				const c = await cliente(tx, nome);
				await sql`
					insert into memberships
						(client_id, plan_id, monthly_cents, credit_cents, status,
						 started_at, expires_on, cancelled_at)
					values (${c}, ${plano}, 15000, 25000, 'cancelled',
					        '2026-01-01', '2026-12-31', '2026-07-15')
				`.execute(tx);
			}
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		const causa = f.causas.find((c) => c.especie === "plano_nao_renovado");

		expect(causa?.quantidade).toBe(3);
		/** 3 × 150,00 congelados no vínculo, não 3 × 200,00 da tabela de hoje. */
		expect(causa?.efeitoCents).toBe(-45_000);
	});

	it("cliente que comprou no mês passado e não neste vira causa", async () => {
		await naClinica(async (tx) => {
			const some = await cliente(tx, "Some");
			const fica = await cliente(tx, "Fica");
			await vender(tx, some, "2026-06-10T14:00:00Z", 40_000);
			await vender(tx, fica, "2026-06-10T14:00:00Z", 30_000);
			await vender(tx, fica, "2026-07-10T14:00:00Z", 30_000);
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		const causa = f.causas.find((c) => c.especie === "cliente_sumiu");

		expect(causa?.quantidade).toBe(1);
		expect(causa?.efeitoCents).toBe(-40_000);
	});

	it("primeira compra da vida no mês vira cliente nova", async () => {
		await naClinica(async (tx) => {
			const velha = await cliente(tx, "Velha");
			const nova = await cliente(tx, "Nova");
			await vender(tx, velha, "2026-03-10T14:00:00Z", 10_000);
			await vender(tx, velha, "2026-07-10T14:00:00Z", 10_000);
			await vender(tx, nova, "2026-07-12T14:00:00Z", 25_000);
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		const causa = f.causas.find((c) => c.especie === "cliente_novo");

		expect(causa?.quantidade).toBe(1);
		expect(causa?.efeitoCents).toBe(25_000);
	});

	/**
	 * A atribuição é estimativa e a régua é simples: comprou dentro de duas
	 * semanas depois de ter recebido. Compra fora da janela não entra.
	 */
	it("atribui só a compra dentro da janela depois da mensagem", async () => {
		await naClinica(async (tx) => {
			const dentro = await cliente(tx, "Dentro");
			const fora = await cliente(tx, "Fora");

			for (const [c, quandoMsg, quandoVenda] of [
				[dentro, "2026-07-01T10:00:00Z", "2026-07-05T14:00:00Z"],
				[fora, "2026-07-01T10:00:00Z", "2026-07-25T14:00:00Z"],
			] as const) {
				await sql`
					insert into messages (client_id, channel, body, guardrail_verdict, sent_at)
					values (${c}, 'whatsapp_cloud', 'Oi', '{}'::jsonb, ${quandoMsg})
				`.execute(tx);
				await vender(tx, c, quandoVenda, 50_000);
			}
		});

		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		expect(f.receitaAtribuidaCents).toBe(50_000);
		expect(f.mensagensEnviadas).toBe(2);
	});

	it("mês sem nada devolve zeros, não quebra", async () => {
		const f = await naClinica((tx) => fatosDoMes(tx, "2026-07"));
		expect(f).toMatchObject({
			receitaCents: 0,
			receitaAnteriorCents: 0,
			causas: [],
			mensagensEnviadas: 0,
			receitaAtribuidaCents: 0,
		});
	});
});

describe("o atalho conversacional", () => {
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	async function agenda(tx: any, clientId: string, quando: string) {
		const prof = (
			await sql<{ id: string }>`
				insert into professionals (name) values ('Dra. Ana') returning id
			`.execute(tx)
		).rows[0]?.id as string;
		const serv = (
			await sql<{ id: string }>`
				insert into services (name, duration_minutes, price_cents)
				values ('Botox', 60, 90000) returning id
			`.execute(tx)
		).rows[0]?.id as string;

		const { rows } = await sql<{ id: string }>`
			insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
			values (${clientId}, ${prof}, ${serv}, ${quando}::timestamptz,
			        ${quando}::timestamptz + interval '1 hour')
			returning id
		`.execute(tx);
		return rows[0]?.id as string;
	}

	/** O critério: "quanto entrou esse mês" sai de dado calculado. */
	it("a receita do mês vem do banco, com a conta", async () => {
		const agora = new Date("2026-07-20T12:00:00Z");
		await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
				values (${c}, '2026-07-05T14:00:00Z', 60000, 0, 60000)
			`.execute(tx);
			/** Cancelada e mês passado não entram. */
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, status)
				values (${c}, '2026-07-06T14:00:00Z', 90000, 0, 90000, 'cancelled')
			`.execute(tx);
			await sql`
				insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
				values (${c}, '2026-06-30T14:00:00Z', 40000, 0, 40000)
			`.execute(tx);
		});

		const r = await naClinica((tx) => receitaDoMesCorrente(tx, agora));
		expect(r.texto).toContain("600,00");
		expect(r.conta).toContain("1 venda");
	});

	it("mês sem venda responde isso em vez de zero", async () => {
		const r = await naClinica((tx) => receitaDoMesCorrente(tx, new Date("2026-07-20T12:00:00Z")));
		expect(r.texto).toMatch(/Nenhuma venda/);
	});

	it("a agenda de hoje conta só o que não foi cancelado", async () => {
		const agora = new Date("2026-07-20T12:00:00Z");
		const id = await naClinica(async (tx) => {
			const c = await cliente(tx, "Marina");
			return agenda(tx, c, "2026-07-20T14:00:00Z");
		});
		await naClinica((tx) =>
			sql`update appointments set status = 'cancelled' where id = ${id}`.execute(tx),
		);

		expect((await naClinica((tx) => agendaDeHoje(tx, agora))).texto).toMatch(/Nenhum horário/);
	});

	/**
	 * Duas Marinas e o atalho escolhendo uma é o jeito mais rápido de a clínica
	 * passar a desconfiar de tudo que ele responde.
	 */
	it("nome ambíguo devolve a ambiguidade em vez de escolher", async () => {
		await naClinica(async (tx) => {
			await cliente(tx, "Marina Souza");
			await cliente(tx, "Marina Lima");
		});

		const r = await naClinica((tx) => gastoDaCliente(tx, "Marina"));
		expect(r.texto).toContain("Marina Souza");
		expect(r.texto).toContain("Marina Lima");
	});

	it("nome que não existe diz que não achou", async () => {
		expect((await naClinica((tx) => gastoDaCliente(tx, "Fulana")))?.texto).toMatch(/Não achei/);
	});
});

describe("a remarcação acontece em dois tempos", () => {
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	async function comHorario(tx: any, nome: string, quando: string) {
		const c = await cliente(tx, nome);
		const prof = (
			await sql<{ id: string }>`
				insert into professionals (name) values (${`Dra. ${nome}`}) returning id
			`.execute(tx)
		).rows[0]?.id as string;
		const serv = (
			await sql<{ id: string }>`
				insert into services (name, duration_minutes, price_cents)
				values ('Botox', 60, 90000) returning id
			`.execute(tx)
		).rows[0]?.id as string;
		const { rows } = await sql<{ id: string }>`
			insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
			values (${c}, ${prof}, ${serv}, ${quando}::timestamptz,
			        ${quando}::timestamptz + interval '1 hour')
			returning id
		`.execute(tx);
		return { clientId: c, appointmentId: rows[0]?.id as string };
	}

	const agora = new Date("2026-07-20T09:00:00Z");

	/**
	 * O critério. A proposta **não escreve**: o horário no banco continua o
	 * mesmo depois de propor.
	 */
	it("propor não move nada", async () => {
		const { appointmentId } = await naClinica((tx) =>
			comHorario(tx, "Marina", "2026-07-22T14:00:00Z"),
		);

		const r = await naClinica((tx) =>
			proporRemarcacao(tx, { nome: "Marina", dia: "2026-07-23", agora }),
		);
		expect(r.ok).toBe(true);

		const depois = await naClinica(async (tx) => {
			const { rows } = await sql<{ starts_at: Date }>`
				select starts_at from appointments where id = ${appointmentId}
			`.execute(tx);
			return rows[0]?.starts_at;
		});
		expect(new Date(depois as Date).toISOString()).toBe("2026-07-22T14:00:00.000Z");
	});

	it("confirmar move, mantendo o horário do dia e a duração", async () => {
		const { appointmentId } = await naClinica((tx) =>
			comHorario(tx, "Marina", "2026-07-22T14:00:00Z"),
		);

		const proposta = await naClinica((tx) =>
			proporRemarcacao(tx, { nome: "Marina", dia: "2026-07-23", agora }),
		);
		if (!proposta.ok) throw new Error(proposta.motivo);

		const feito = await naClinica((tx) =>
			aplicarRemarcacao(tx, {
				appointmentId,
				deEsperado: proposta.proposta.de,
				para: proposta.proposta.para,
			}),
		);
		expect(feito.ok).toBe(true);

		const depois = await naClinica(async (tx) => {
			const { rows } = await sql<{ starts_at: Date; ends_at: Date }>`
				select starts_at, ends_at from appointments where id = ${appointmentId}
			`.execute(tx);
			return rows[0];
		});
		expect(new Date(depois?.starts_at as Date).toISOString()).toBe("2026-07-23T14:00:00.000Z");
		expect(new Date(depois?.ends_at as Date).toISOString()).toBe("2026-07-23T15:00:00.000Z");
	});

	/**
	 * Duas pessoas mexendo na agenda ao mesmo tempo: a segunda moveria um
	 * horário que já não é o que ela viu na proposta.
	 */
	it("recusa quando o horário mudou entre a proposta e o clique", async () => {
		const { appointmentId } = await naClinica((tx) =>
			comHorario(tx, "Marina", "2026-07-22T14:00:00Z"),
		);

		const proposta = await naClinica((tx) =>
			proporRemarcacao(tx, { nome: "Marina", dia: "2026-07-23", agora }),
		);
		if (!proposta.ok) throw new Error(proposta.motivo);

		/** Alguém mexeu pela Agenda no meio do caminho. */
		await naClinica((tx) =>
			sql`
				update appointments
				set starts_at = '2026-07-22T16:00:00Z', ends_at = '2026-07-22T17:00:00Z'
				where id = ${appointmentId}
			`.execute(tx),
		);

		const feito = await naClinica((tx) =>
			aplicarRemarcacao(tx, {
				appointmentId,
				deEsperado: proposta.proposta.de,
				para: proposta.proposta.para,
			}),
		);
		expect(feito.ok).toBe(false);
		expect(feito.ok === false && feito.motivo).toMatch(/mudou desde a proposta/);
	});

	it("mais de um horário marcado manda para a Agenda em vez de adivinhar", async () => {
		await naClinica(async (tx) => {
			const { clientId } = await comHorario(tx, "Marina", "2026-07-22T14:00:00Z");
			const prof2 = (
				await sql<{ id: string }>`
					insert into professionals (name) values ('Dra. Bia') returning id
				`.execute(tx)
			).rows[0]?.id as string;
			const serv2 = (
				await sql<{ id: string }>`
					insert into services (name, duration_minutes, price_cents)
					values ('Peeling', 60, 50000) returning id
				`.execute(tx)
			).rows[0]?.id as string;
			await sql`
				insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
				values (${clientId}, ${prof2}, ${serv2}, '2026-07-24T14:00:00Z', '2026-07-24T15:00:00Z')
			`.execute(tx);
		});

		const r = await naClinica((tx) =>
			proporRemarcacao(tx, { nome: "Marina", dia: "2026-07-25", agora }),
		);
		expect(r.ok).toBe(false);
		expect(r.ok === false && r.motivo).toMatch(/mais de um horário/);
	});

	it("sem horário marcado, diz isso", async () => {
		await naClinica((tx) => cliente(tx, "Marina"));
		const r = await naClinica((tx) =>
			proporRemarcacao(tx, { nome: "Marina", dia: "2026-07-23", agora }),
		);
		expect(r.ok).toBe(false);
	});

	/** A restrição do banco é a autoridade sobre agenda dupla, não uma régua nossa. */
	it("recusa quando a profissional já tem outro atendimento no horário", async () => {
		const { appointmentId } = await naClinica(async (tx) => {
			const feito = await comHorario(tx, "Marina", "2026-07-22T14:00:00Z");
			const { rows } = await sql<{ professional_id: string; service_id: string }>`
				select professional_id, service_id from appointments where id = ${feito.appointmentId}
			`.execute(tx);
			const outra = await cliente(tx, "Bia");
			await sql`
				insert into appointments (client_id, professional_id, service_id, starts_at, ends_at)
				values (${outra}, ${rows[0]?.professional_id}, ${rows[0]?.service_id},
				        '2026-07-23T14:00:00Z', '2026-07-23T15:00:00Z')
			`.execute(tx);
			return feito;
		});

		const feito = await naClinica((tx) =>
			aplicarRemarcacao(tx, {
				appointmentId,
				deEsperado: new Date("2026-07-22T14:00:00Z"),
				para: new Date("2026-07-23T14:00:00Z"),
			}),
		);
		expect(feito.ok).toBe(false);
		expect(feito.ok === false && feito.motivo).toMatch(/já tem outro atendimento/);
	});
});
