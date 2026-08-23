import type { RegistroClinico, RegistroParaGravar } from "@pelevia/core";
import {
	conferirIntegridade,
	hashDoConteudo,
	prepararCorrecao,
	prepararRegistro,
	versaoAtual,
} from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import { anexar, foiCorrigido, gravarRegistro, lerCadeia } from "./clinical-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * O prontuário contra o banco de verdade.
 *
 * O teste que justifica o arquivo é o primeiro: `update` numa linha de
 * `clinical_records` **falha**. Regra de aplicação basta até o dia em que não
 * basta, e prontuário editável não vale nada num processo.
 *
 * Não há limpeza entre os testes — não pode haver: a tabela recusa `delete` e
 * `truncate`. Cada teste cria a própria cliente e olha só para ela, que é
 * exatamente como o dado se comporta em produção.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_clin";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let profissional: string;
let outroProfissional: string;

const CAMPOS = { produto: "Botox 100U", lote: "L-4210", validade: "2027-03-01", quantidade: 20 };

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
		values ('shard-clin', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-clin", { control, shardFor: () => shard })
	).schema;

	const ids = await naClinica(async (tx) => {
		const a = await sql<{ id: string }>`
			insert into professionals (name) values ('Ludmilla') returning id
		`.execute(tx);
		const b = await sql<{ id: string }>`
			insert into professionals (name) values ('Tainá') returning id
		`.execute(tx);
		return { a: a.rows[0]?.id as string, b: b.rows[0]?.id as string };
	});
	profissional = ids.a;
	outroProfissional = ids.b;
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

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function cliente(tx: any, nome: string): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into clients (name) values (${nome}) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

async function registroDe(
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	tx: any,
	clientId: string,
	campos: Record<string, unknown> = CAMPOS,
): Promise<string> {
	const r = prepararRegistro({
		clientId,
		attendanceId: null,
		authorId: profissional,
		template: "injetavel",
		campos,
	});
	if (!r.ok) throw new Error(`corpo inválido no teste: ${JSON.stringify(r.rejeicoes)}`);
	return gravarRegistro(tx, r.registro);
}

/**
 * Uma correção escrita **sem passar pelo domínio**, para testar a trava do
 * banco. `prepararCorrecao` recusaria antes; o ponto aqui é o que sobra
 * quando alguém não a chama.
 */
function correcaoCrua(original: RegistroClinico, lote: string): RegistroParaGravar {
	const body = { ...CAMPOS, lote };
	return {
		clientId: original.clientId,
		attendanceId: original.attendanceId,
		authorId: original.authorId,
		template: original.template,
		body,
		contentHash: hashDoConteudo(body),
		supersedes: original.id,
	};
}

describe("o prontuário é somente inserção", () => {
	it("UPDATE numa linha de clinical_records falha", async () => {
		/**
		 * O critério inteiro da tarefa em uma linha. Se este teste passar a
		 * ficar verde por outro motivo, é porque alguém tirou o gatilho.
		 */
		const id = await naClinica(async (tx) => registroDe(tx, await cliente(tx, "Imutável")));

		await expect(
			naClinica((tx) =>
				sql`update clinical_records set body = '{"lote":"OUTRO"}'::jsonb where id = ${id}`.execute(
					tx,
				),
			),
		).rejects.toThrow(/somente inserção/);
	});

	it("DELETE também falha", async () => {
		const id = await naClinica(async (tx) => registroDe(tx, await cliente(tx, "Não apaga")));
		await expect(
			naClinica((tx) => sql`delete from clinical_records where id = ${id}`.execute(tx)),
		).rejects.toThrow(/somente inserção/);
	});

	it("TRUNCATE também falha", async () => {
		await expect(
			naClinica((tx) => sql`truncate clinical_records cascade`.execute(tx)),
		).rejects.toThrow(/somente inserção/);
	});

	it("a mensagem diz o que fazer no lugar", async () => {
		/**
		 * Quem esbarra nisto é um dev com um bug em mãos. "Permission denied"
		 * não ajuda; "correção cria linha nova com supersedes" ajuda.
		 */
		const id = await naClinica(async (tx) => registroDe(tx, await cliente(tx, "Mensagem")));
		await expect(
			naClinica((tx) =>
				sql`update clinical_records set template = 'geral' where id = ${id}`.execute(tx),
			),
		).rejects.toThrow(/supersedes/);
	});

	it("apagar um anexo também falha", async () => {
		// Apagar a foto de um registro é editar o registro.
		const anexoId = await naClinica(async (tx) => {
			const reg = await registroDe(tx, await cliente(tx, "Com foto"));
			return anexar(tx, {
				recordId: reg,
				objectKey: `clinic/${clinica}/antes.jpg`,
				mime: "image/jpeg",
				bytes: 91_233,
				contentHash: hashDoConteudo({ arquivo: "antes.jpg" }),
			});
		});

		await expect(
			naClinica((tx) => sql`delete from clinical_attachments where id = ${anexoId}`.execute(tx)),
		).rejects.toThrow(/somente inserção/);
	});
});

describe("corrigir cria linha nova", () => {
	it("a correção aponta para a original e as duas continuam lá", async () => {
		const { clientId, atual, total } = await naClinica(async (tx) => {
			const clientId = await cliente(tx, "Corrigida");
			await registroDe(tx, clientId);

			const cadeia = await lerCadeia(tx, clientId);
			const original = cadeia[0];
			if (!original) throw new Error("sem registro");

			const c = prepararCorrecao(original, outroProfissional, { ...CAMPOS, lote: "L-9999" });
			if (!c.ok || !("registro" in c)) throw new Error("correção recusada");
			await gravarRegistro(tx, c.registro);

			const depois = await lerCadeia(tx, clientId);
			return { clientId, atual: versaoAtual(depois), total: depois.length };
		});

		expect(total).toBe(2);
		expect(atual?.body.lote).toBe("L-9999");
		expect(atual?.supersedes).not.toBeNull();
		expect(atual?.authorId).toBe(outroProfissional);
		expect(clientId).toBeTruthy();
	});

	it("o banco recusa duas correções sobre a mesma linha", async () => {
		/**
		 * Sem isto a cadeia bifurca e "a versão atual" vira pergunta sem
		 * resposta. A regra também existe no domínio; esta é a que sobrevive a
		 * duas abas abertas ao mesmo tempo.
		 */
		const original = await naClinica(async (tx) => {
			const clientId = await cliente(tx, "Duas correções");
			await registroDe(tx, clientId);
			const o = (await lerCadeia(tx, clientId))[0] as RegistroClinico;
			await gravarRegistro(tx, correcaoCrua(o, "L-A"));
			return o;
		});

		await expect(
			naClinica((tx) => gravarRegistro(tx, correcaoCrua(original, "L-B"))),
		).rejects.toThrow(/clinical_records_uma_correcao/);
	});

	it("o domínio recusa antes de o banco precisar recusar", async () => {
		const recusa = await naClinica(async (tx) => {
			const clientId = await cliente(tx, "Já corrigida");
			await registroDe(tx, clientId);
			const o = (await lerCadeia(tx, clientId))[0] as RegistroClinico;
			await gravarRegistro(tx, correcaoCrua(o, "L-A"));
			return prepararCorrecao(o, profissional, CAMPOS, await foiCorrigido(tx, o.id));
		});

		expect(recusa.ok).toBe(false);
		if (recusa.ok) return;
		expect("recusa" in recusa && recusa.recusa).toBe("ja_corrigido");
	});
});

describe("o hash sobrevive à ida e volta pelo jsonb", () => {
	it("o que volta do banco confere com o hash guardado", async () => {
		/**
		 * O teste que importa de verdade: `jsonb` reordena as chaves. Um hash
		 * ingênuo acusaria adulteração aqui, em cima de uma linha intacta.
		 */
		const divergencias = await naClinica(async (tx) => {
			const clientId = await cliente(tx, "Ida e volta");
			await registroDe(tx, clientId, {
				...CAMPOS,
				pontos: "glabela, têmpora",
				observacao: "edema discreto na região frontal",
			});
			return conferirIntegridade(await lerCadeia(tx, clientId));
		});

		expect(divergencias).toEqual([]);
	});

	it("linha mexida por fora do gatilho é detectada", async () => {
		/**
		 * O gatilho recusa `update` — então a única forma de simular a mexida é
		 * desabilitá-lo, que é exatamente o cenário que o hash existe para
		 * cobrir: alteração feita por fora da aplicação.
		 */
		const divergencias = await naClinica(async (tx) => {
			const clientId = await cliente(tx, "Mexida por fora");
			const id = await registroDe(tx, clientId);

			await sql`alter table clinical_records disable trigger clinical_records_imutavel`.execute(tx);
			await sql`
				update clinical_records set body = jsonb_set(body, '{lote}', '"L-FALSO"')
				where id = ${id}
			`.execute(tx);
			await sql`alter table clinical_records enable trigger clinical_records_imutavel`.execute(tx);

			return conferirIntegridade(await lerCadeia(tx, clientId));
		});

		expect(divergencias).toHaveLength(1);
	});
});
