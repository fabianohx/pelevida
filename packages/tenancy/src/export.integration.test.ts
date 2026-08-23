import { conferirCadeia, prepararAssinatura } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { gravarAssinatura, lerCadeiaDeDocumentos, ultimoElo } from "./documento-repo";
import {
	type ExportDaClinica,
	ExportIncompativelError,
	exportarClinica,
	restaurarClinica,
	tabelasEmOrdem,
} from "./export-repo";
import { confirmarServico, semearServicos, servicosParaRevisar } from "./onboarding-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O export, e a volta dele.
 *
 * O critério que justifica o arquivo é o terceiro: **um export restaurado num
 * schema novo, em outro shard, reproduz os mesmos dados**. Um arquivo que
 * ninguém consegue restaurar é um arquivo, não uma saída — e a promessa do
 * produto é que a clínica pode sair.
 *
 * Por isso o teste usa **dois bancos de verdade**, não dois schemas do mesmo:
 * shard diferente é onde uma dependência escondida no `search_path` apareceria.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const ORIGEM = "pelevia_shard_export_a";
const DESTINO = "pelevia_shard_export_b";
const url = (n: string) => base.replace(/\/[^/]+$/, `/${n}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shardA: Db;
let shardB: Db;
let admin: Db;
let clinicaA: string;
let clinicaB: string;

beforeAll(async () => {
	admin = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base }) }),
	});
	for (const n of [ORIGEM, DESTINO]) {
		await sql`drop database if exists ${sql.id(n)}`.execute(admin);
		await sql`create database ${sql.id(n)}`.execute(admin);
	}

	control = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: base, max: 4 }) }),
	});
	shardA = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: url(ORIGEM), max: 4 }) }),
	});
	shardB = new Kysely({
		dialect: new PostgresDialect({ pool: new Pool({ connectionString: url(DESTINO), max: 4 }) }),
	});

	await sql`drop schema public cascade; create schema public`.execute(control);
	const { error } = await controlMigrator(control).migrateToLatest();
	if (error) throw error;

	await sql`
		insert into datasources (id, host, database, secret_ref)
		values ('shard-a', 'localhost', ${ORIGEM}, 'sm://t'),
		       ('shard-b', 'localhost', ${DESTINO}, 'sm://t')
	`.execute(control);

	await ensureTemplate(shardA);
	await ensureTemplate(shardB);

	clinicaA = (
		await provisionTenant({ name: "Origem" }, "shard-a", { control, shardFor: () => shardA })
	).schema;
	clinicaB = (
		await provisionTenant({ name: "Destino" }, "shard-b", { control, shardFor: () => shardB })
	).schema;

	await semear();
}, 180_000);

afterAll(async () => {
	await control?.destroy();
	await shardA?.destroy();
	await shardB?.destroy();
	for (const n of [ORIGEM, DESTINO]) {
		await sql`drop database if exists ${sql.id(n)}`.execute(admin).catch(() => {});
	}
	await admin?.destroy();
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function em<T>(shard: Db, schema: string, fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(schema)}, public`.execute(tx);
		return fn(tx);
	});
}

/**
 * Uma clínica pequena mas com todos os formatos difíceis: `jsonb`, `bytea`,
 * `date`, `timestamptz`, autorreferência e coluna gerada. São eles que quebram
 * um round-trip ingênuo.
 */
async function semear(): Promise<void> {
	await em(shardA, clinicaA, async (tx) => {
		const cliente = (
			await sql<{ id: string }>`
				insert into clients (name, phone_e164, birth_date, consent_contact)
				values ('Marina Souza', '+5562999990000', '1990-03-15', true)
				returning id
			`.execute(tx)
		).rows[0]?.id as string;

		const prof = (
			await sql<{ id: string }>`
				insert into professionals (name) values ('Dra. Ana') returning id
			`.execute(tx)
		).rows[0]?.id as string;

		const serv = (
			await sql<{ id: string }>`
				insert into services (name, duration_minutes, price_cents, privacy_class)
				values ('Botox', 60, 90000, 'sensitive') returning id
			`.execute(tx)
		).rows[0]?.id as string;

		await sql`
			insert into attendances (client_id, professional_id, service_id, performed_at)
			values (${cliente}, ${prof}, ${serv}, '2026-06-10T14:00:00Z')
		`.execute(tx);

		/** Coluna gerada: `counts_as_revenue` sai de `status` e não pode ser escrita. */
		await sql`
			insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents)
			values (${cliente}, '2026-06-10T15:00:00Z', 100000, 10000, 90000)
		`.execute(tx);

		/** `jsonb` e `bytea` na mesma tabela, mais a autorreferência. */
		const primeiro = (
			await sql<{ id: string }>`
				insert into clinical_records
					(client_id, author_id, template, body, content_hash)
				values (${cliente}, ${prof}, 'geral', '{"nota":"primeira"}'::jsonb,
				        '\\x0102'::bytea)
				returning id
			`.execute(tx)
		).rows[0]?.id as string;

		await sql`
			insert into clinical_records
				(client_id, author_id, template, body, content_hash, supersedes)
			values (${cliente}, ${prof}, 'geral', '{"nota":"corrigida"}'::jsonb,
			        '\\x0304'::bytea, ${primeiro})
		`.execute(tx);

		/**
		 * Dois documentos assinados, encadeados. É o que faz a verificação na
		 * cópia ter sentido: um elo só não prova encadeamento nenhum.
		 */
		const modelo = (
			await sql<{ id: string }>`
				insert into document_templates (kind, title, body_md, version)
				values ('consent', 'Consentimento', 'Corpo do termo', 1)
				returning id
			`.execute(tx)
		).rows[0]?.id as string;

		for (const corpo of ["Termo da Marina, primeira via", "Autorização de imagem"]) {
			const anterior = await ultimoElo(tx);
			const p = prepararAssinatura(
				{
					clientId: cliente,
					templateId: modelo,
					templateVersion: 1,
					corpo,
					assinaturaPng: new Uint8Array([137, 80, 78, 71]),
					evidencia: {
						assinadoEm: new Date("2026-06-10T16:00:00Z"),
						ip: "191.30.10.7",
						userAgent: "Mozilla/5.0",
						metodo: "in_person",
						prova: null,
					},
				},
				anterior,
			);
			if (!p.ok) throw new Error(p.recusas.map((r) => r.motivo).join(", "));
			await gravarAssinatura(tx, p.documento);
		}
	});
}

/** As tabelas com linha, e o que há nelas — o que a comparação precisa ver. */
// biome-ignore lint/suspicious/noExplicitAny: comparação crua entre dois bancos
async function retrato(shard: Db, schema: string): Promise<Record<string, any[]>> {
	return em(shard, schema, async (tx) => {
		const nomes = await tabelasEmOrdem(tx);
		// biome-ignore lint/suspicious/noExplicitAny: comparação crua entre dois bancos
		const fora: Record<string, any[]> = {};

		for (const nome of nomes) {
			const { rows } = await sql<Record<string, unknown>>`
				select * from ${sql.ref(nome)}
			`.execute(tx);
			if (rows.length > 0) fora[nome] = rows;
		}
		return fora;
	});
}

describe("a ordem das tabelas sai do catálogo", () => {
	/** Uma lista à mão envelhece na primeira migração, e o que ela esquecer some. */
	it("inclui todas as tabelas do schema, menos as de migração", async () => {
		const ordem = await em(shardA, clinicaA, (tx) => tabelasEmOrdem(tx));

		expect(ordem).toContain("clients");
		expect(ordem).toContain("dashboard_widgets");
		expect(ordem).not.toContain("kysely_migration");
	});

	it("pai antes de filho", async () => {
		const ordem = await em(shardA, clinicaA, (tx) => tabelasEmOrdem(tx));
		expect(ordem.indexOf("clients")).toBeLessThan(ordem.indexOf("attendances"));
		expect(ordem.indexOf("services")).toBeLessThan(ordem.indexOf("attendances"));
		expect(ordem.indexOf("sales")).toBeLessThan(ordem.indexOf("sale_items"));
	});
});

describe("o export volta idêntico noutro shard", () => {
	/**
	 * O critério, inteiro. Exporta do shard A, restaura no shard B, e os dois
	 * retratos são iguais — mesma linha, mesmo `jsonb`, mesmo `bytea`, mesma
	 * data, mesmo id.
	 */
	it("restaura em outro banco e reproduz os mesmos dados", async () => {
		const doc = await em(shardA, clinicaA, (tx) =>
			exportarClinica(tx, new Date("2026-08-24T12:00:00Z")),
		);

		/** Passa por JSON de verdade: é assim que o arquivo chega na mão da clínica. */
		const arquivo = JSON.parse(JSON.stringify(doc)) as ExportDaClinica;
		const linhas = await em(shardB, clinicaB, (tx) => restaurarClinica(tx, arquivo));

		expect(linhas).toBeGreaterThan(0);
		expect(await retrato(shardB, clinicaB)).toEqual(await retrato(shardA, clinicaA));
	});

	it("a coluna gerada volta certa, sem ser escrita", async () => {
		const { rows } = await em(shardB, clinicaB, (tx) =>
			sql<{ counts_as_revenue: boolean }>`
				select counts_as_revenue from sales
			`.execute(tx),
		);
		expect(rows[0]?.counts_as_revenue).toBe(true);
	});

	/**
	 * O critério que estava adiado desde a Task 27, esperando "o passo de
	 * verificação da mudança de shard". O passo é este: a clínica restaurada em
	 * outro banco recalcula a cadeia inteira, e ela tem que fechar. Um export
	 * que traz documento assinado com a cadeia quebrada traz um documento sem
	 * valor probatório — e traz sem avisar.
	 */
	it("a cadeia de assinaturas fecha na cópia, recalculada no destino", async () => {
		const cadeia = await em(shardB, clinicaB, (tx) => lerCadeiaDeDocumentos(tx));

		expect(cadeia.length).toBeGreaterThan(1);
		expect(conferirCadeia(cadeia)).toEqual([]);
	});

	/** E a verificação **detecta** de verdade: adulterar o corpo na cópia quebra. */
	it("adulterar o corpo na cópia quebra a verificação", async () => {
		const cadeia = await em(shardB, clinicaB, (tx) => lerCadeiaDeDocumentos(tx));
		const adulterada = cadeia.map((d, i) => (i === 0 ? { ...d, corpo: `${d.corpo} (mexido)` } : d));

		const quebras = conferirCadeia(adulterada);
		expect(quebras.length).toBeGreaterThan(0);
		expect(quebras[0]?.motivo).toBe("conteudo_alterado");
	});

	it("a cadeia de correção do prontuário sobrevive", async () => {
		const { rows } = await em(shardB, clinicaB, (tx) =>
			sql<{ n: string }>`
				select count(*) as n from clinical_records where supersedes is not null
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(1);
	});

	it("restaurar por cima é recusado", async () => {
		const doc = await em(shardA, clinicaA, (tx) =>
			exportarClinica(tx, new Date("2026-08-24T12:00:00Z")),
		);
		await expect(em(shardB, clinicaB, (tx) => restaurarClinica(tx, doc))).rejects.toThrow(
			/já tem dados/,
		);
	});

	it("export de outra versão é recusado em vez de importado torto", async () => {
		const doc = await em(shardA, clinicaA, (tx) =>
			exportarClinica(tx, new Date("2026-08-24T12:00:00Z")),
		);

		await expect(
			em(shardB, clinicaB, (tx) => restaurarClinica(tx, { ...doc, versao: 99 })),
		).rejects.toBeInstanceOf(ExportIncompativelError);
	});
});

describe("o catálogo de partida", () => {
	/**
	 * Catálogo vazio faz a clínica desistir no dia em que estava mais disposta:
	 * são quarenta cadastros antes de a primeira tela fazer sentido.
	 */
	it("semear enche o catálogo e é idempotente", async () => {
		const vazia = (
			await provisionTenant({ name: "Nova" }, "shard-b", { control, shardFor: () => shardB })
		).schema;

		const primeira = await em(shardB, vazia, (tx) => semearServicos(tx));
		const segunda = await em(shardB, vazia, (tx) => semearServicos(tx));

		expect(primeira).toBeGreaterThan(10);
		expect(segunda).toBe(0);

		const { rows } = await em(shardB, vazia, (tx) =>
			sql<{ n: string }>`select count(*) as n from services`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(primeira);
	});

	/**
	 * O critério: tudo entra marcado. Nenhum serviço semeado chega como decisão
	 * da clínica — um chute nosso não pode virar mensagem sem alguém confirmar.
	 */
	it("tudo entra para revisão, nada como decisão da clínica", async () => {
		const clinica = (
			await provisionTenant({ name: "Marcada" }, "shard-b", { control, shardFor: () => shardB })
		).schema;
		const semeados = await em(shardB, clinica, (tx) => semearServicos(tx));

		const paraRevisar = await em(shardB, clinica, (tx) => servicosParaRevisar(tx));
		expect(paraRevisar).toHaveLength(semeados);

		const { rows } = await em(shardB, clinica, (tx) =>
			sql<{ n: string }>`
				select count(*) as n from services where interval_source = 'clinic'
					and return_interval_days is not null
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	/**
	 * Confirmar tira da lista **mesmo sem mudar o número**: é a diferença entre
	 * "ninguém olhou" e "alguém olhou e concordou".
	 */
	it("confirmar sem mudar nada tira da lista", async () => {
		const clinica = (
			await provisionTenant({ name: "Confirmada" }, "shard-b", { control, shardFor: () => shardB })
		).schema;
		await em(shardB, clinica, (tx) => semearServicos(tx));

		const antes = await em(shardB, clinica, (tx) => servicosParaRevisar(tx));
		const alvo = antes[0] as (typeof antes)[number];

		await em(shardB, clinica, (tx) =>
			confirmarServico(tx, alvo.id, {
				intervaloDias: alvo.intervaloDias,
				precoCents: 15_000,
			}),
		);

		const depois = await em(shardB, clinica, (tx) => servicosParaRevisar(tx));
		expect(depois.map((s) => s.id)).not.toContain(alvo.id);
		expect(depois).toHaveLength(antes.length - 1);
	});

	/** Preço zero também é pendência: um serviço a R$ 0 no caixa aparece na frente da cliente. */
	it("preço zero mantém o serviço na lista", async () => {
		const clinica = (
			await provisionTenant({ name: "Sem preço" }, "shard-b", { control, shardFor: () => shardB })
		).schema;
		await em(shardB, clinica, (tx) => semearServicos(tx));

		const antes = await em(shardB, clinica, (tx) => servicosParaRevisar(tx));
		const alvo = antes[0] as (typeof antes)[number];

		await em(shardB, clinica, (tx) =>
			confirmarServico(tx, alvo.id, { intervaloDias: alvo.intervaloDias, precoCents: 0 }),
		);

		const depois = await em(shardB, clinica, (tx) => servicosParaRevisar(tx));
		expect(depois.map((s) => s.id)).toContain(alvo.id);
	});
});
