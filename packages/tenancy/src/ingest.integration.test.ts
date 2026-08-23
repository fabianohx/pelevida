import { ingerir, recuperarParaBuiltin, recuperarParaTenant } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { criarFonte, fontesNaFila, marcarParaReindexar } from "./base-repo";
import { portasDeIngestao, trechosParaReprocessar } from "./corpus-repo";
import { portaDeBusca } from "./corpus-search";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * A ingestão contra o banco.
 *
 * As regras já estão testadas sem infraestrutura em `@pelevia/core`. O que só
 * aparece aqui é a atomicidade da troca de trechos e o estado real das linhas
 * depois de cada caminho.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_ingest";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;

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
		values ('shard-ing', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-ing", { control, shardFor: () => shard })
	).schema;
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
		await sql`delete from knowledge_sources`.execute(tx);
		await sql`delete from agents`.execute(tx);
		await sql`delete from clients`.execute(tx);
	});
});

async function novaFonte(title: string): Promise<string> {
	return naClinica(async (tx) => {
		const { rows } = await sql<{ id: string }>`
			insert into knowledge_sources (kind, title, locator)
			values ('document'::knowledge_kind, ${title}, 's3://doc.pdf')
			returning id
		`.execute(tx);
		return rows[0]?.id as string;
	});
}

async function estadoDa(id: string) {
	return naClinica(async (tx) => {
		const { rows } = await sql<{
			state: string;
			privacy: string;
			state_detail: string | null;
			bytes: string | null;
			indexed_at: Date | null;
		}>`
			select state, privacy, state_detail, bytes, indexed_at
			from knowledge_sources where id = ${id}
		`.execute(tx);
		return rows[0];
	});
}

async function trechosDe(id: string) {
	return naClinica(async (tx) => {
		const { rows } = await sql<{ ordinal: number; body: string; privacy: string }>`
			select ordinal, body, privacy from knowledge_chunks
			where source_id = ${id} order by ordinal
		`.execute(tx);
		return rows;
	});
}

const rodar = (id: string, texto: string, opts: { maxChars?: number } = {}) =>
	naClinica((tx) =>
		ingerir(
			{ id, kind: "document", title: "doc", locator: "s3://doc.pdf", body: null },
			portasDeIngestao(tx, { buscar: async () => ({ texto, bytes: texto.length }) }),
			opts,
		),
	);

describe("documento público", () => {
	it("vira trechos recuperáveis, com estado e data", async () => {
		const id = await novaFonte("Tabela de preços");
		const r = await rodar(id, "Limpeza de pele: R$ 180.\n\nBotox: R$ 1.200.", { maxChars: 30 });

		expect(r.estado).toBe("indexed");
		expect(r.privacy).toBe("public");

		const e = await estadoDa(id);
		expect(e?.state).toBe("indexed");
		expect(e?.privacy).toBe("public");
		expect(e?.indexed_at).not.toBeNull();

		const t = await trechosDe(id);
		expect(t.length).toBe(r.trechos);
		for (const x of t) expect(x.privacy).toBe("public");
	});
});

describe("documento que nomeia uma cliente real", () => {
	it("é classificado como sensível sem nenhuma palavra sensível", async () => {
		await naClinica((tx) =>
			sql`insert into clients (name) values ('Maria Souza Ferreira')`.execute(tx),
		);
		const id = await novaFonte("Protocolo com exemplos");
		const r = await rodar(id, "Evolução: Maria Souza Ferreira respondeu bem à segunda sessão.");

		expect(r.privacy).toBe("sensitive");
		expect((await estadoDa(id))?.privacy).toBe("sensitive");
		for (const t of await trechosDe(id)) expect(t.privacy).toBe("sensitive");
	});

	it("cliente anonimizada não entra no cruzamento", async () => {
		/**
		 * O nome de uma anonimizada é "Cliente anonimizada (protocolo)". Cruzar
		 * por ele marcaria como sensível todo documento que citasse o protocolo.
		 */
		await naClinica((tx) =>
			sql`
				insert into clients (name, anonymized_at) values ('Cliente anonimizada (X)', now())
			`.execute(tx),
		);
		const id = await novaFonte("Ata");
		const r = await rodar(id, "Pedido Cliente anonimizada (X) concluído.");
		expect(r.privacy).toBe("public");
	});
});

describe("reingestão", () => {
	it("substitui os trechos em vez de acrescentar", async () => {
		const id = await novaFonte("Tabela");
		await rodar(id, ["A".repeat(40), "B".repeat(40), "C".repeat(40)].join("\n\n"), {
			maxChars: 50,
		});
		const antes = await trechosDe(id);
		expect(antes.length).toBeGreaterThan(1);

		// O documento encolheu. Sem substituir, os trechos velhos continuariam
		// recuperáveis — respondendo com uma versão que não existe mais.
		await rodar(id, "Só isto agora.", { maxChars: 50 });
		const depois = await trechosDe(id);

		expect(depois).toHaveLength(1);
		expect(depois[0]?.body).toBe("Só isto agora.");
	});

	it("falha no meio não deixa o documento sem trecho nenhum", async () => {
		const id = await novaFonte("Tabela");
		await rodar(id, "Versão boa.", { maxChars: 50 });
		expect(await trechosDe(id)).toHaveLength(1);

		// A transação inteira é do chamador: um erro depois do delete desfaz o
		// delete junto.
		await expect(
			naClinica(async (tx) => {
				const portas = portasDeIngestao(tx, {
					buscar: async () => ({ texto: "irrelevante", bytes: 11 }),
				});
				await portas.substituirTrechos(id, [{ ordinal: 0, body: "nova", privacy: "public" }]);
				throw new Error("caiu depois de trocar");
			}),
		).rejects.toThrow(/caiu depois de trocar/);

		const t = await trechosDe(id);
		expect(t).toHaveLength(1);
		expect(t[0]?.body).toBe("Versão boa.");
	});
});

describe("caminhos que não indexam", () => {
	it("fonte vazia vai para quarentena com motivo legível", async () => {
		const id = await novaFonte("PDF sem texto");
		const r = await rodar(id, "   ");

		expect(r.estado).toBe("quarantined");
		const e = await estadoDa(id);
		expect(e?.state).toBe("quarantined");
		expect(e?.state_detail).toMatch(/vazia|não tem texto/);
		expect(e?.state_detail).not.toMatch(/null|undefined|Error/);
	});

	it("erro na leitura vira `failed`, e nada fica recuperável", async () => {
		const id = await novaFonte("Link quebrado");
		const r = await naClinica((tx) =>
			ingerir(
				{ id, kind: "link", title: "x", locator: "https://exemplo/404", body: null },
				portasDeIngestao(tx, {
					buscar: async () => {
						throw new Error("404 Not Found");
					},
				}),
			),
		);

		expect(r.estado).toBe("failed");
		expect(await trechosDe(id)).toEqual([]);
		expect((await estadoDa(id))?.state_detail).toMatch(/Não foi possível ler/);
	});

	it("o banco recusaria `indexed` sem classificação — e o código nunca chega lá", async () => {
		const id = await novaFonte("Doc");
		await rodar(id, "Texto qualquer.");
		// Chegou a indexed, então passou por classified: a restrição do banco
		// (`ks_indexed_exige_classificacao`) não teria deixado de outro jeito.
		expect((await estadoDa(id))?.privacy).not.toBe("unclassified");
	});
});

describe("busca no acervo, com o piso de privacidade no banco", () => {
	beforeEach(async () => {
		await naClinica((tx) =>
			sql`insert into clients (name) values ('Maria Souza Ferreira')`.execute(tx),
		);

		const publico = await novaFonte("Tabela de preços");
		await rodar(publico, "O botox custa mil e duzentos reais e dura quatro meses.");

		const sensivel = await novaFonte("Protocolo");
		await rodar(sensivel, "Maria Souza Ferreira faz botox e respondeu bem ao protocolo.");
	});

	it("agente da clínica não recebe o trecho sensível, mesmo procurando por ele", async () => {
		const r = await naClinica((tx) =>
			recuperarParaTenant(portaDeBusca(tx), "botox", { agentId: null }),
		);
		expect(r.length).toBeGreaterThan(0);
		for (const t of r) expect(t.privacy).toBe("public");
		expect(r.some((t) => t.body.includes("Maria Souza"))).toBe(false);
	});

	it("agente embutido com permissão clínica recebe os dois", async () => {
		const r = await naClinica((tx) =>
			recuperarParaBuiltin(portaDeBusca(tx), "botox", {
				agentId: null,
				temCapacidadeClinica: true,
			}),
		);
		expect(r.some((t) => t.privacy === "sensitive")).toBe(true);
	});

	it("fonte que não chegou a `indexed` não aparece na busca", async () => {
		const id = await novaFonte("Em quarentena");
		await rodar(id, "   ");
		const r = await naClinica((tx) =>
			recuperarParaBuiltin(portaDeBusca(tx), "quarentena", {
				agentId: null,
				temCapacidadeClinica: true,
			}),
		);
		expect(r).toEqual([]);
	});

	it("a camada de outro agente não vaza para este", async () => {
		const outro = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into agents (provenance, name) values ('tenant'::agent_provenance, 'Outro')
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		const esteAgente = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into agents (provenance, name) values ('tenant'::agent_provenance, 'Este')
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		const id = await naClinica(async (tx) => {
			const { rows } = await sql<{ id: string }>`
				insert into knowledge_sources (kind, title, locator, agent_id)
				values ('document'::knowledge_kind, 'Do outro agente', 's3://x', ${outro})
				returning id
			`.execute(tx);
			return rows[0]?.id as string;
		});
		await rodar(id, "Segredo do outro agente sobre botox.");

		const r = await naClinica((tx) =>
			recuperarParaTenant(portaDeBusca(tx), "botox", { agentId: esteAgente }),
		);
		expect(r.some((t) => t.body.includes("Segredo do outro"))).toBe(false);
	});
});

describe("o vetor e o modelo que o produziu", () => {
	const VETOR = Array.from({ length: 1536 }, (_, i) => i / 1536);

	/**
	 * O critério: o modelo fica **junto** do vetor. Sem ele, trocar de modelo é
	 * reprocessar às cegas — e uma reindexação interrompida deixa metade do
	 * acervo comparando vetores de dois modelos, o que não falha: devolve
	 * resultado ruim.
	 */
	it("grava o modelo junto de cada vetor", async () => {
		const fonte = await novaFonte("Com vetor");
		const id = await naClinica(async (tx) => {
			const portas = portasDeIngestao(tx, {
				buscar: async () => ({ texto: "x", bytes: 1 }),
				vetorizar: async (textos) => ({
					vetores: textos.map(() => VETOR),
					modelo: "modelo-de-teste",
				}),
			});
			await portas.substituirTrechos(fonte, [
				{ ordinal: 0, body: "primeiro", privacy: "public" },
				{ ordinal: 1, body: "segundo", privacy: "public" },
			]);
			return fonte;
		});

		const { rows } = await naClinica((tx) =>
			sql<{ embedding_model: string | null; tem: boolean }>`
				select embedding_model, embedding is not null as tem
				from knowledge_chunks where source_id = ${id} order by ordinal
			`.execute(tx),
		);

		expect(rows).toHaveLength(2);
		for (const r of rows) {
			expect(r.embedding_model).toBe("modelo-de-teste");
			expect(r.tem).toBe(true);
		}
	});

	/**
	 * O fornecedor fora **não** cancela a ingestão. Sem vetor o trecho ainda é
	 * achado por busca textual; sem trecho ele não é achado de jeito nenhum.
	 */
	it("fornecedor de embedding fora não impede a ingestão", async () => {
		const fonte = await novaFonte("Sem vetor");
		const id = await naClinica(async (tx) => {
			const portas = portasDeIngestao(tx, {
				buscar: async () => ({ texto: "x", bytes: 1 }),
				vetorizar: async () => {
					throw new Error("503");
				},
			});
			await portas.substituirTrechos(fonte, [{ ordinal: 0, body: "texto", privacy: "public" }]);
			return fonte;
		});

		const { rows } = await naClinica((tx) =>
			sql<{ body: string; embedding_model: string | null; tem: boolean }>`
				select body, embedding_model, embedding is not null as tem
				from knowledge_chunks where source_id = ${id}
			`.execute(tx),
		);

		expect(rows).toHaveLength(1);
		expect(rows[0]?.body).toBe("texto");
		expect(rows[0]?.tem).toBe(false);
		expect(rows[0]?.embedding_model).toBeNull();
	});

	/** É a consulta que dá sentido à coluna: o que ainda não está no modelo de hoje. */
	it("sabe quantos trechos faltam reprocessar", async () => {
		const comVetor = await novaFonte("Velho");
		const semVetor = await novaFonte("Sem");
		await naClinica(async (tx) => {
			await portasDeIngestao(tx, {
				buscar: async () => ({ texto: "x", bytes: 1 }),
				vetorizar: async (t) => ({ vetores: t.map(() => VETOR), modelo: "modelo-velho" }),
			}).substituirTrechos(comVetor, [{ ordinal: 0, body: "a", privacy: "public" }]);

			await portasDeIngestao(tx, {
				buscar: async () => ({ texto: "x", bytes: 1 }),
			}).substituirTrechos(semVetor, [{ ordinal: 0, body: "b", privacy: "public" }]);
		});

		expect(await naClinica((tx) => trechosParaReprocessar(tx, "modelo-novo"))).toBe(2);
		expect(await naClinica((tx) => trechosParaReprocessar(tx, "modelo-velho"))).toBe(1);
	});
});

/**
 * A fila: cadastrar, pegar para trabalhar, reenfileirar.
 *
 * É o pedaço que faltava entre a tela e o worker. Antes disto, a Base de IA
 * sabia listar e marcar "ler de novo"; nada nunca lia, e o "ler de novo"
 * comparava com um estado que não existe no enum.
 */
describe("a fila do acervo", () => {
	it("fonte nova nasce pending e não classificada", async () => {
		const id = await naClinica((tx) =>
			criarFonte(tx, { especie: "link", titulo: "Protocolo", localizador: "https://x.br/p" }),
		);

		const e = await estadoDa(id);
		expect(e?.state).toBe("pending");
		expect(e?.privacy).toBe("unclassified");
	});

	/**
	 * O `check` do banco é a trava de verdade da regra 9. Nenhum caminho de
	 * código pode marcar `indexed` sem classificar, e o teste prova que nem SQL
	 * cru consegue.
	 */
	it("o banco recusa indexed sem classificação, mesmo por SQL cru", async () => {
		const id = await naClinica((tx) =>
			criarFonte(tx, { especie: "prompt", titulo: "T", corpo: "x" }),
		);

		await expect(
			naClinica((tx) =>
				sql`update knowledge_sources set state = 'indexed' where id = ${id}`.execute(tx),
			),
		).rejects.toThrow(/ks_indexed_exige_classificacao/);
	});

	it("a fila devolve só o que está pending, mais antigo primeiro", async () => {
		const a = await naClinica((tx) =>
			criarFonte(tx, { especie: "prompt", titulo: "A", corpo: "1" }),
		);
		const b = await naClinica((tx) =>
			criarFonte(tx, { especie: "prompt", titulo: "B", corpo: "2" }),
		);
		await naClinica((tx) =>
			sql`update knowledge_sources set state = 'failed' where id = ${b}`.execute(tx),
		);

		const fila = await naClinica((tx) => fontesNaFila(tx, 10));
		expect(fila.map((f) => f.id)).toEqual([a]);
	});

	it("respeita o limite do lote, para uma clínica não segurar a vez das outras", async () => {
		for (const n of ["A", "B", "C"]) {
			await naClinica((tx) => criarFonte(tx, { especie: "prompt", titulo: n, corpo: n }));
		}
		expect(await naClinica((tx) => fontesNaFila(tx, 2))).toHaveLength(2);
	});

	/**
	 * O `where` comparava com `'indexing'`, que não existe no enum — Postgres
	 * respondia `invalid input value for enum ingest_state` e o botão "Ler de
	 * novo" dava 500 desde o dia em que foi escrito. Nenhum teste chamava esta
	 * função; os que existiam escreviam SQL cru com os nomes certos.
	 */
	it("reenfileira uma fonte já indexada", async () => {
		const id = await naClinica((tx) =>
			criarFonte(tx, { especie: "prompt", titulo: "T", corpo: "oi" }),
		);
		await naClinica((tx) =>
			ingerir(
				{ id, kind: "prompt", title: "T", locator: null, body: "oi" },
				portasDeIngestao(tx, { buscar: async () => ({ texto: "", bytes: 0 }) }),
			),
		);
		expect((await estadoDa(id))?.state).toBe("indexed");

		expect(await naClinica((tx) => marcarParaReindexar(tx, id))).toBe(true);
		expect((await estadoDa(id))?.state).toBe("pending");
	});

	it.each(["fetching", "classified"])("recusa reenfileirar quem está em %s", async (estado) => {
		const id = await naClinica((tx) =>
			criarFonte(tx, { especie: "prompt", titulo: "T", corpo: "x" }),
		);
		await naClinica((tx) =>
			sql`update knowledge_sources set state = ${estado}::ingest_state where id = ${id}`.execute(
				tx,
			),
		);

		expect(await naClinica((tx) => marcarParaReindexar(tx, id))).toBe(false);
		expect((await estadoDa(id))?.state).toBe(estado);
	});
});
