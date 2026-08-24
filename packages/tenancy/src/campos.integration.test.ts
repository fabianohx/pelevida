import type { DefinicaoNova } from "@pelevia/core";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { controlMigrator } from "../../db/src/control/migrations";
import {
	arquivarDefinicao,
	ClienteInexistenteError,
	criarDefinicao,
	editarDefinicao,
	gravarValores,
	lerDefinicoes,
	lerValores,
	reativarDefinicao,
	rotulosEmUso,
	simularTroca,
	trocarTipo,
} from "./campos-repo";
import { lerGradeDeClientes } from "./grade-repo";
import { ensureTemplate, provisionTenant } from "./provision";

/**
 * Campos personalizados contra o Postgres.
 *
 * O que só o banco pode provar, e por isso está aqui: o gatilho que exige que a
 * coluna preenchida corresponda ao tipo do campo, as restrições que recusam uma
 * definição incoerente, a permissão clínica sendo filtro de **consulta**, e a
 * troca de tipo migrando os valores de verdade.
 */

const base = process.env.CONTROL_DATABASE_URL;
if (!base) throw new Error("CONTROL_DATABASE_URL não definida. `pnpm db:up` primeiro.");

const NOME = "pelevia_shard_campos";
const urlShard = base.replace(/\/[^/]+$/, `/${NOME}`);

// biome-ignore lint/suspicious/noExplicitAny: inspeção crua de catálogo
type Db = Kysely<any>;
let control: Db;
let shard: Db;
let admin: Db;
let clinica: string;
let ana: string;
let bia: string;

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
		values ('shard-campos', 'localhost', ${NOME}, 'sm://t')
	`.execute(control);
	await ensureTemplate(shard);
	clinica = (
		await provisionTenant({ name: "Clínica" }, "shard-campos", { control, shardFor: () => shard })
	).schema;

	[ana, bia] = await naClinica(async (tx) => {
		const r = await sql<{ id: string }>`
			insert into clients (name) values ('Ana Souza'), ('Bia Lima') returning id
		`.execute(tx);
		return [r.rows[0]?.id as string, r.rows[1]?.id as string];
	});
}, 120_000);

afterAll(async () => {
	await control?.destroy();
	await shard?.destroy();
	await sql`drop database if exists ${sql.id(NOME)}`.execute(admin).catch(() => {});
	await admin?.destroy();
});

beforeEach(async () => {
	/** `cascade` na chave estrangeira leva os valores junto. */
	await naClinica((tx) => sql`delete from client_field_defs`.execute(tx));
});

// biome-ignore lint/suspicious/noExplicitAny: consulta crua
async function naClinica<T>(fn: (tx: any) => Promise<T>): Promise<T> {
	return shard.transaction().execute(async (tx) => {
		await sql`set local search_path to ${sql.id(clinica)}, public`.execute(tx);
		return fn(tx);
	});
}

const base_: DefinicaoNova = {
	rotulo: "Indicação",
	tipo: "texto",
	opcoes: [],
	obrigatorio: false,
	clinico: false,
	visivelParaAgente: false,
	posicao: 0,
};
const TEXTO = base_;
const ESCOLHA: DefinicaoNova = {
	...base_,
	rotulo: "Tipo de pele",
	tipo: "escolha",
	opcoes: ["I", "II", "III"],
	posicao: 1,
};
const CLINICO: DefinicaoNova = { ...base_, rotulo: "Alergias", clinico: true, posicao: 2 };
const NUMERO: DefinicaoNova = { ...base_, rotulo: "Sessões", tipo: "numero", posicao: 3 };

describe("o banco recusa o que o validador recusaria", () => {
	it("tipo desconhecido não entra", async () => {
		await expect(
			naClinica((tx) => criarDefinicao(tx, { ...TEXTO, tipo: "arquivo" as never })),
		).rejects.toThrow(/tipo_conhecido/);
	});

	it("escolha sem opção não entra", async () => {
		await expect(naClinica((tx) => criarDefinicao(tx, { ...ESCOLHA, opcoes: [] }))).rejects.toThrow(
			/opcoes_coerentes/,
		);
	});

	it("opções em campo de texto não entram", async () => {
		await expect(
			naClinica((tx) =>
				sql`
					insert into client_field_defs (label, type, options)
					values ('Nota', 'texto', '["a"]'::jsonb)
				`.execute(tx),
			),
		).rejects.toThrow(/opcoes_coerentes/);
	});

	/** Dado clínico nunca vai ao modelo, e o par proibido é proibido no banco. */
	it("clínico e visível para agente não convivem", async () => {
		await expect(
			naClinica((tx) => criarDefinicao(tx, { ...CLINICO, visivelParaAgente: true })),
		).rejects.toThrow(/clinico_nao_vai_ao_modelo/);
	});

	it("dois campos ativos não têm o mesmo nome", async () => {
		await naClinica((tx) => criarDefinicao(tx, TEXTO));
		await expect(naClinica((tx) => criarDefinicao(tx, TEXTO))).rejects.toThrow(/rotulo_unico/);
	});

	/**
	 * O oposto do formato anterior, e de propósito: os valores ficam presos ao
	 * campo antigo pelo `id`, então reaproveitar o nome não ressuscita nada.
	 */
	it("o nome de um campo arquivado pode ser reaproveitado", async () => {
		const n = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, TEXTO);
			await gravarValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }), {
				[id]: "Marina",
			});
			await arquivarDefinicao(tx, id);
			await criarDefinicao(tx, TEXTO);
			return (await lerDefinicoes(tx, { podeClinico: true, incluirArquivados: true })).length;
		});
		expect(n).toBe(2);
	});
});

describe("o valor tem que caber no tipo do campo", () => {
	/**
	 * O `check` garante que só uma coluna está preenchida; ele não pode garantir
	 * **qual**, porque o tipo mora na outra tabela. Sem o gatilho, um número em
	 * `value_text` passaria — e sairia da consulta ordenando lexicalmente.
	 */
	it("número gravado na coluna de texto é recusado", async () => {
		await expect(
			naClinica(async (tx) => {
				const id = await criarDefinicao(tx, NUMERO);
				await sql`
					insert into client_field_values (client_id, field_id, value_text)
					values (${ana}, ${id}, '3')
				`.execute(tx);
			}),
		).rejects.toThrow(/não corresponde ao tipo/i);
	});

	it("texto gravado na coluna de número é recusado", async () => {
		await expect(
			naClinica(async (tx) => {
				const id = await criarDefinicao(tx, TEXTO);
				await sql`
					insert into client_field_values (client_id, field_id, value_number)
					values (${ana}, ${id}, 3)
				`.execute(tx);
			}),
		).rejects.toThrow(/não corresponde ao tipo/i);
	});

	/**
	 * As duas travas se sobrepõem, e o gatilho dispara primeiro — gatilho `before
	 * row` roda antes de `check` no Postgres. Para provar que o `check` sozinho
	 * também recusa, ele é desligado nestes dois casos. Sem isso o `check`
	 * ficaria sem teste: apagá-lo não deixaria nada vermelho.
	 */
	// biome-ignore lint/suspicious/noExplicitAny: consulta crua
	async function semOGatilho<T>(fn: (tx: any) => Promise<T>): Promise<T> {
		return naClinica(async (tx) => {
			await sql`
				alter table client_field_values disable trigger client_field_values_tipo_certo
			`.execute(tx);
			return fn(tx);
		});
	}

	it("duas colunas preenchidas é recusado pelo check", async () => {
		await expect(
			semOGatilho(async (tx) => {
				const id = await criarDefinicao(tx, TEXTO);
				await sql`
					insert into client_field_values (client_id, field_id, value_text, value_number)
					values (${ana}, ${id}, 'x', 3)
				`.execute(tx);
			}),
		).rejects.toThrow(/um_valor/);
	});

	it("nenhuma coluna preenchida é recusado — vazio é não ter linha", async () => {
		await expect(
			semOGatilho(async (tx) => {
				const id = await criarDefinicao(tx, TEXTO);
				await sql`
					insert into client_field_values (client_id, field_id) values (${ana}, ${id})
				`.execute(tx);
			}),
		).rejects.toThrow(/um_valor/);
	});

	/** E com o gatilho ligado — que é o estado real — a coluna errada não passa. */
	it("o gatilho é quem pega primeiro, e pega", async () => {
		await expect(
			naClinica(async (tx) => {
				const id = await criarDefinicao(tx, TEXTO);
				await sql`
					insert into client_field_values (client_id, field_id, value_text, value_number)
					values (${ana}, ${id}, 'x', 3)
				`.execute(tx);
			}),
		).rejects.toThrow(/não corresponde ao tipo/i);
	});

	/** `numeric` volta como string do driver. Sem o `Number()`, o campo some. */
	it("número volta número, e não string", async () => {
		const v = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, NUMERO);
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			await gravarValores(tx, ana, defs, { [id]: 2.5 });
			return lerValores(tx, ana, defs);
		});
		expect(Object.values(v)).toEqual([2.5]);
	});

	it("data volta no formato do domínio", async () => {
		const v = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, { ...base_, rotulo: "Início", tipo: "data" });
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			await gravarValores(tx, ana, defs, { [id]: "2026-03-01" });
			return lerValores(tx, ana, defs);
		});
		expect(Object.values(v)).toEqual(["2026-03-01"]);
	});

	it("acento e aspas sobrevivem à ida e volta", async () => {
		const v = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, TEXTO);
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			await gravarValores(tx, ana, defs, { [id]: 'Márcia "da recepção"' });
			return lerValores(tx, ana, defs);
		});
		expect(Object.values(v)).toEqual(['Márcia "da recepção"']);
	});
});

describe("a permissão clínica filtra a consulta, não a tela", () => {
	beforeEach(async () => {
		await naClinica(async (tx) => {
			const t = await criarDefinicao(tx, TEXTO);
			const c = await criarDefinicao(tx, CLINICO);
			await gravarValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }), {
				[t]: "Márcia",
				[c]: "dipirona",
			});
		});
	});

	it("sem clinical.read, a definição não aparece", async () => {
		const defs = await naClinica((tx) => lerDefinicoes(tx, { podeClinico: false }));
		expect(defs.map((d) => d.rotulo)).toEqual(["Indicação"]);
	});

	/**
	 * O que importa: o valor não sai do Postgres. Escondê-lo na tela deixaria
	 * "dipirona" no HTML da grade, que é exatamente onde alguém o encontraria.
	 */
	it("sem clinical.read, o valor não chega à grade", async () => {
		const linhas = await naClinica(async (tx) =>
			lerGradeDeClientes(tx, await lerDefinicoes(tx, { podeClinico: false })),
		);
		expect(JSON.stringify(linhas)).not.toContain("dipirona");
		expect(Object.values(linhas.find((l) => l.id === ana)?.campos ?? {})).toEqual(["Márcia"]);
	});

	it("com clinical.read, chega", async () => {
		const linhas = await naClinica(async (tx) =>
			lerGradeDeClientes(tx, await lerDefinicoes(tx, { podeClinico: true })),
		);
		const campos = Object.values(linhas.find((l) => l.id === ana)?.campos ?? {}).sort();
		expect(campos).toEqual(["Márcia", "dipirona"]);
	});

	/** A recepção abre a ficha, muda o que vê e salva. */
	it("a recepção salvando não apaga o campo clínico", async () => {
		const final = await naClinica(async (tx) => {
			const visiveis = await lerDefinicoes(tx, { podeClinico: false });
			const alvo = visiveis[0]?.id as string;
			await gravarValores(tx, ana, visiveis, { [alvo]: "Joana" });
			return lerValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }));
		});
		expect(Object.values(final).sort()).toEqual(["Joana", "dipirona"]);
	});

	it("esvaziar um campo visível apaga só ele", async () => {
		const final = await naClinica(async (tx) => {
			await gravarValores(tx, ana, await lerDefinicoes(tx, { podeClinico: false }), {});
			return lerValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }));
		});
		expect(Object.values(final)).toEqual(["dipirona"]);
	});

	it("cliente que não existe estoura em vez de gravar em lugar nenhum", async () => {
		await expect(
			naClinica((tx) => gravarValores(tx, "00000000-0000-0000-0000-000000000000", [], {})),
		).rejects.toThrow(ClienteInexistenteError);
	});
});

describe("arquivar preserva o valor", () => {
	it("some das ativas e continua legível na ficha", async () => {
		const r = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, TEXTO);
			await gravarValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }), {
				[id]: "Márcia",
			});
			await arquivarDefinicao(tx, id);

			const ativas = await lerDefinicoes(tx, { podeClinico: true });
			const todas = await lerDefinicoes(tx, { podeClinico: true, incluirArquivados: true });
			return {
				ativas: ativas.length,
				todas: todas.length,
				valores: await lerValores(tx, ana, todas),
			};
		});
		expect(r).toMatchObject({ ativas: 0, todas: 1 });
		expect(Object.values(r.valores)).toEqual(["Márcia"]);
	});

	/**
	 * O jeito de perder o dado seria salvar a ficha depois de arquivar: o campo
	 * não está no formulário, chega ausente, e ausente significa apagado.
	 */
	it("salvar a ficha depois de arquivar não apaga o valor", async () => {
		const final = await naClinica(async (tx) => {
			const velho = await criarDefinicao(tx, TEXTO);
			const novo = await criarDefinicao(tx, ESCOLHA);
			await gravarValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }), {
				[velho]: "Márcia",
				[novo]: "II",
			});
			await arquivarDefinicao(tx, velho);

			const todas = await lerDefinicoes(tx, { podeClinico: true, incluirArquivados: true });
			await gravarValores(tx, ana, todas, { [novo]: "III" });
			return lerValores(tx, ana, todas);
		});
		expect(Object.values(final).sort()).toEqual(["III", "Márcia"]);
	});

	it("reativar traz de volta", async () => {
		const n = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, TEXTO);
			await arquivarDefinicao(tx, id);
			await reativarDefinicao(tx, id);
			return (await lerDefinicoes(tx, { podeClinico: true })).length;
		});
		expect(n).toBe(1);
	});

	it("rotulosEmUso ignora arquivados e o próprio campo em edição", async () => {
		const r = await naClinica(async (tx) => {
			const a = await criarDefinicao(tx, TEXTO);
			const b = await criarDefinicao(tx, ESCOLHA);
			await arquivarDefinicao(tx, a);
			return { todos: await rotulosEmUso(tx), exceto: await rotulosEmUso(tx, b) };
		});
		expect(r.todos).toEqual(["Tipo de pele"]);
		expect(r.exceto).toEqual([]);
	});

	/** Tirar uma opção da lista não apaga quem respondeu aquilo. */
	it("editar as opções não mexe nos valores gravados", async () => {
		const final = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, ESCOLHA);
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			await gravarValores(tx, ana, defs, { [id]: "III" });
			await editarDefinicao(tx, id, { ...ESCOLHA, opcoes: ["I", "II"] }, "escolha");
			return lerValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true }));
		});
		expect(Object.values(final)).toEqual(["III"]);
	});
});

describe("trocar o tipo é uma migração de dado", () => {
	async function comValores(d: DefinicaoNova, valores: Record<string, string | number>) {
		return naClinica(async (tx) => {
			const id = await criarDefinicao(tx, d);
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			for (const [cliente, v] of Object.entries(valores)) {
				await gravarValores(tx, cliente, defs, { [id]: v });
			}
			return id;
		});
	}

	it("a simulação diz quem converte e quem perde, sem escrever nada", async () => {
		const id = await comValores(TEXTO, { [ana]: "3", [bia]: "muitas" });
		const s = await naClinica((tx) => simularTroca(tx, id, { tipo: "numero", opcoes: [] }));

		expect(s.total).toBe(2);
		expect(s.convertidos).toEqual([{ clientId: ana, valor: 3 }]);
		expect(s.perdas).toEqual([{ clientId: bia, nomeDaCliente: "Bia Lima", valorAtual: "muitas" }]);

		/** Simular não muda nada: o campo continua texto e os dois valores lá. */
		const depois = await naClinica(async (tx) => {
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			return { tipo: defs[0]?.tipo, ana: await lerValores(tx, ana, defs) };
		});
		expect(depois.tipo).toBe("texto");
		expect(Object.values(depois.ana)).toEqual(["3"]);
	});

	it("trocar converte quem dá e apaga quem não dá", async () => {
		const id = await comValores(TEXTO, { [ana]: "3", [bia]: "muitas" });
		await naClinica((tx) => trocarTipo(tx, id, { tipo: "numero", opcoes: [] }));

		const r = await naClinica(async (tx) => {
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			return {
				tipo: defs[0]?.tipo,
				ana: await lerValores(tx, ana, defs),
				bia: await lerValores(tx, bia, defs),
			};
		});
		expect(r.tipo).toBe("numero");
		expect(Object.values(r.ana)).toEqual([3]);
		expect(r.bia).toEqual({});
	});

	/**
	 * A linha de quem **não** converte tem que sumir do banco, e não só da
	 * leitura.
	 *
	 * `lerValores` já a descartaria — o valor está na coluna do tipo antigo e o
	 * conversor recusa. Isso torna o defeito invisível pelo domínio: a consulta
	 * devolve o certo enquanto o banco guarda uma linha que o gatilho jamais
	 * teria aceitado. Por isso este teste olha o catálogo, e por isso usa um
	 * valor que **perde** — com valores que convertem, o `upsert` limpa a coluna
	 * velha sozinho e o teste passaria sem a limpeza existir.
	 */
	it("não sobra nenhuma linha na coluna do tipo antigo", async () => {
		const id = await comValores(TEXTO, { [ana]: "3", [bia]: "muitas" });
		await naClinica((tx) => trocarTipo(tx, id, { tipo: "numero", opcoes: [] }));

		const { rows } = await naClinica((tx) =>
			sql<{ n: string }>`
				select count(*) as n from client_field_values
				where field_id = ${id} and value_text is not null
			`.execute(tx),
		);
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it("texto para escolha perde quem respondeu fora da lista nova", async () => {
		const id = await comValores(TEXTO, { [ana]: "Instagram", [bia]: "amiga" });
		const s = await naClinica((tx) =>
			trocarTipo(tx, id, { tipo: "escolha", opcoes: ["Instagram", "Google"] }),
		);
		expect(s.perdas.map((p) => p.nomeDaCliente)).toEqual(["Bia Lima"]);

		const opcoes = await naClinica(
			async (tx) => (await lerDefinicoes(tx, { podeClinico: true }))[0],
		);
		expect(opcoes?.opcoes).toEqual(["Instagram", "Google"]);
	});

	it("número para texto não perde ninguém", async () => {
		const id = await comValores(NUMERO, { [ana]: 3, [bia]: 5 });
		const s = await naClinica((tx) => trocarTipo(tx, id, { tipo: "texto", opcoes: [] }));
		expect(s.perdas).toEqual([]);

		const v = await naClinica(async (tx) =>
			lerValores(tx, ana, await lerDefinicoes(tx, { podeClinico: true })),
		);
		expect(Object.values(v)).toEqual(["3"]);
	});

	it("campo que ninguém preencheu troca sem perda", async () => {
		const id = await naClinica((tx) => criarDefinicao(tx, TEXTO));
		const s = await naClinica((tx) => trocarTipo(tx, id, { tipo: "data", opcoes: [] }));
		expect(s).toMatchObject({ total: 0, perdas: [] });
	});

	/**
	 * A troca é uma transação. Se a reinserção estourasse no meio, o campo
	 * ficaria com o tipo novo e os valores do tipo velho apagados — o pior dos
	 * dois mundos. Aqui isso é forçado abortando de propósito.
	 */
	it("erro no meio da troca desfaz tudo", async () => {
		const id = await comValores(TEXTO, { [ana]: "3" });
		await expect(
			naClinica(async (tx) => {
				await trocarTipo(tx, id, { tipo: "numero", opcoes: [] });
				throw new Error("aborta");
			}),
		).rejects.toThrow("aborta");

		const r = await naClinica(async (tx) => {
			const defs = await lerDefinicoes(tx, { podeClinico: true });
			return { tipo: defs[0]?.tipo, valores: await lerValores(tx, ana, defs) };
		});
		expect(r.tipo).toBe("texto");
		expect(Object.values(r.valores)).toEqual(["3"]);
	});
});

describe("apagar a cliente leva o que a clínica anotou sobre ela", () => {
	/** LGPD: exclusão a pedido da titular não pode deixar resíduo. */
	it("cascade nos valores", async () => {
		const sobraram = await naClinica(async (tx) => {
			const id = await criarDefinicao(tx, TEXTO);
			const { rows } = await sql<{ id: string }>`
				insert into clients (name) values ('Some Depois') returning id
			`.execute(tx);
			const alvo = rows[0]?.id as string;
			await gravarValores(tx, alvo, await lerDefinicoes(tx, { podeClinico: true }), {
				[id]: "Márcia",
			});
			await sql`delete from clients where id = ${alvo}`.execute(tx);
			const c = await sql<{ n: string }>`
				select count(*) as n from client_field_values where client_id = ${alvo}
			`.execute(tx);
			return Number(c.rows[0]?.n);
		});
		expect(sobraram).toBe(0);
	});
});
