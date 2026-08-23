import { conferirCadeia, hashDaCadeia, hashDoDocumento, prepararAssinatura } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	criarModelo,
	editarModelo,
	gravarAssinatura,
	lerCadeiaDeDocumentos,
	lerModelos,
	ultimoElo,
} from "./documento-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Documentos assinados contra o banco.
 *
 * O critério da tarefa é um: **alterar o corpo de um documento assinado quebra
 * a conferência da cadeia**. Aqui isso é provado contra o Postgres, com o
 * gatilho de imutabilidade desabilitado — porque é exatamente esse o cenário
 * que a cadeia existe para cobrir: mexida feita por fora da aplicação.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_doc";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let cliente: string;
let modelo: string;
let contador = 0;

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const AGORA = new Date("2026-08-22T17:30:00Z");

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
		values ('shard-doc', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-doc", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const c = await sql<{ id: string }>`
			insert into clients (name) values ('Cliente') returning id
		`.execute(tx);
		const m = await criarModelo(tx, {
			especie: "consent",
			titulo: "Termo de consentimento",
			corpoMd: "Eu, {{cliente.nome}}, autorizo.",
			ativo: true,
		});
		return { c: c.rows[0]?.id as string, m };
	});
	cliente = ids.c;
	modelo = ids.m;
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
 * Sem limpeza entre testes: a tabela recusa `delete`, como o prontuário. A
 * cadeia é acumulativa de propósito, e conferi-la inteira a cada teste é o que
 * garante que nenhum teste deixou um elo torto para trás.
 */
// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function assinar(tx: any, texto?: string): Promise<string> {
	contador += 1;
	const anterior = await ultimoElo(tx);
	const r = prepararAssinatura(
		{
			clientId: cliente,
			templateId: modelo,
			templateVersion: 1,
			corpo: texto ?? `Documento ${contador}`,
			assinaturaPng: PNG,
			evidencia: {
				assinadoEm: AGORA,
				ip: "189.4.10.22",
				userAgent: "Mozilla/5.0 (iPhone)",
				metodo: "in_person",
				prova: null,
			},
		},
		anterior,
	);
	if (!r.ok) throw new Error(`recusado: ${JSON.stringify(r.recusas)}`);
	return (await gravarAssinatura(tx, r.documento)).id;
}

describe("o modelo versiona", () => {
	it("editar sobe a versão", async () => {
		/** "Qual texto ela viu" precisa ter resposta anos depois. */
		const versao = await naClinica(async (tx) => {
			const id = await criarModelo(tx, {
				especie: "contract",
				titulo: "Contrato",
				corpoMd: "Texto v1",
				ativo: true,
			});
			await editarModelo(tx, id, { titulo: "Contrato", corpoMd: "Texto v2", ativo: true });
			return (await lerModelos(tx)).find((m) => m.id === id)?.versao;
		});
		expect(versao).toBe(2);
	});
});

describe("o documento assinado é imutável", () => {
	it("UPDATE no corpo falha", async () => {
		const id = await naClinica((tx) => assinar(tx));
		await expect(
			naClinica((tx) =>
				sql`update signed_documents set rendered_body = 'outro' where id = ${id}`.execute(tx),
			),
		).rejects.toThrow(/somente inserção/);
	});

	it("DELETE falha", async () => {
		const id = await naClinica((tx) => assinar(tx));
		await expect(
			naClinica((tx) => sql`delete from signed_documents where id = ${id}`.execute(tx)),
		).rejects.toThrow(/somente inserção/);
	});
});

describe("a cadeia de evidência", () => {
	it("cadeia gravada confere", async () => {
		await naClinica((tx) => assinar(tx));
		await naClinica((tx) => assinar(tx));
		expect(await naClinica(async (tx) => conferirCadeia(await lerCadeiaDeDocumentos(tx)))).toEqual(
			[],
		);
	});

	it("o primeiro documento tem elo anterior nulo, os outros não", async () => {
		const cadeia = await naClinica((tx) => lerCadeiaDeDocumentos(tx));
		expect(cadeia[0]?.chainPrevHash).toBeNull();
		expect(cadeia[1]?.chainPrevHash).not.toBeNull();
	});

	it("cada elo aponta para o hash do anterior", async () => {
		const cadeia = await naClinica((tx) => lerCadeiaDeDocumentos(tx));
		for (let i = 1; i < cadeia.length; i++) {
			expect(Buffer.from(cadeia[i]?.chainPrevHash as Uint8Array)).toEqual(
				Buffer.from(cadeia[i - 1]?.chainHash as Uint8Array),
			);
		}
	});

	it("alterar o corpo por fora quebra a conferência", async () => {
		/**
		 * O critério da tarefa. O gatilho é desabilitado de propósito: o cenário
		 * que a cadeia cobre é justamente a mexida feita por fora da aplicação,
		 * e com o gatilho ligado ela nem acontece.
		 */
		const id = await naClinica((tx) => assinar(tx, "Texto original"));

		const quebras = await naClinica(async (tx) => {
			await sql`alter table signed_documents disable trigger signed_documents_imutavel`.execute(tx);
			await sql`
				update signed_documents set rendered_body = 'Texto adulterado' where id = ${id}
			`.execute(tx);
			await sql`alter table signed_documents enable trigger signed_documents_imutavel`.execute(tx);

			return conferirCadeia(await lerCadeiaDeDocumentos(tx));
		});

		expect(quebras.map((q) => q.motivo)).toContain("conteudo_alterado");
		expect(quebras.some((q) => q.documentoId === id)).toBe(true);

		/** Desfaz, para os testes seguintes verem uma cadeia íntegra. */
		await naClinica(async (tx) => {
			await sql`alter table signed_documents disable trigger signed_documents_imutavel`.execute(tx);
			await sql`
				update signed_documents set rendered_body = 'Texto original' where id = ${id}
			`.execute(tx);
			await sql`alter table signed_documents enable trigger signed_documents_imutavel`.execute(tx);
		});

		expect(await naClinica(async (tx) => conferirCadeia(await lerCadeiaDeDocumentos(tx)))).toEqual(
			[],
		);
	});

	it("adulterar o corpo e o content_hash junto ainda quebra o elo seguinte", async () => {
		/**
		 * A fraude esperta. Só fecha reescrevendo todos os elos seguintes, que é
		 * reescrever a tabela inteira — e é isso que separa "não editamos" de
		 * "não dá para editar sem aparecer".
		 */
		const alvo = await naClinica(async (tx) => {
			await assinar(tx, "Antes");
			await assinar(tx, "Depois");
			const cadeia = await lerCadeiaDeDocumentos(tx);
			return cadeia[cadeia.length - 2];
		});
		if (!alvo) throw new Error("sem alvo");

		const novoCorpo = "Adulterado com hash refeito";
		const novoContent = hashDoDocumento(novoCorpo, alvo.assinaturaPng);
		const novoChain = hashDaCadeia(novoContent, alvo.chainPrevHash);

		const quebras = await naClinica(async (tx) => {
			await sql`alter table signed_documents disable trigger signed_documents_imutavel`.execute(tx);
			await sql`
				update signed_documents
				set rendered_body = ${novoCorpo}, content_hash = ${novoContent}, chain_hash = ${novoChain}
				where id = ${alvo.id}
			`.execute(tx);
			await sql`alter table signed_documents enable trigger signed_documents_imutavel`.execute(tx);
			return conferirCadeia(await lerCadeiaDeDocumentos(tx));
		});

		/** O elo seguinte aponta para o `chain_hash` antigo, e é ele que denuncia. */
		expect(quebras.map((q) => q.motivo)).toContain("elo_anterior_errado");

		await naClinica(async (tx) => {
			await sql`alter table signed_documents disable trigger signed_documents_imutavel`.execute(tx);
			await sql`
				update signed_documents
				set rendered_body = ${alvo.corpo}, content_hash = ${Buffer.from(alvo.contentHash)},
				    chain_hash = ${Buffer.from(alvo.chainHash)}
				where id = ${alvo.id}
			`.execute(tx);
			await sql`alter table signed_documents enable trigger signed_documents_imutavel`.execute(tx);
		});
	});

	it("duas assinaturas simultâneas não bifurcam a cadeia", async () => {
		/**
		 * Sem o cadeado, as duas leem o mesmo último elo e gravam dois documentos
		 * apontando para ele — e uma cadeia que bifurca não confere nunca mais.
		 */
		const antes = (await naClinica((tx) => lerCadeiaDeDocumentos(tx))).length;

		await Promise.all([naClinica((tx) => assinar(tx)), naClinica((tx) => assinar(tx))]);

		const cadeia = await naClinica((tx) => lerCadeiaDeDocumentos(tx));
		expect(cadeia).toHaveLength(antes + 2);
		expect(conferirCadeia(cadeia)).toEqual([]);
	});

	it("o chain_hash é único no banco", async () => {
		/**
		 * Cinto e suspensório: mesmo que o cadeado falhasse, dois elos iguais
		 * seriam recusados pela unicidade em vez de aceitos em silêncio.
		 */
		const cadeia = await naClinica((tx) => lerCadeiaDeDocumentos(tx));
		const primeiro = cadeia[0];
		if (!primeiro) throw new Error("cadeia vazia");

		await expect(
			naClinica((tx) =>
				sql`
					insert into signed_documents
						(client_id, template_id, template_version, rendered_body, signature_png,
						 signed_at, signer_ip, signer_user_agent, identity_method,
						 content_hash, chain_hash)
					values (${cliente}, ${modelo}, 1, 'x', ${Buffer.from(PNG)}, now(),
					        '1.2.3.4'::inet, 'ua', 'in_person',
					        ${Buffer.from(primeiro.contentHash)}, ${Buffer.from(primeiro.chainHash)})
				`.execute(tx),
			),
		).rejects.toThrow(/chain_hash/);
	});

	it("a evidência volta inteira do banco", async () => {
		const d = (await naClinica((tx) => lerCadeiaDeDocumentos(tx)))[0];
		expect(d?.evidencia.ip).toBe("189.4.10.22");
		expect(d?.evidencia.userAgent).toBe("Mozilla/5.0 (iPhone)");
		expect(d?.evidencia.metodo).toBe("in_person");
	});
});
