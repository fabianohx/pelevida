import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O export da clínica, e a volta dele.
 *
 * O critério do produto é curto e caro: **o export é grátis, self-service e
 * existe desde o primeiro dia**. Uma clínica que não consegue sair é uma
 * clínica presa, e um sistema que prende é um sistema que para de melhorar —
 * ele não precisa mais.
 *
 * O que o torna verdadeiro é a volta: um export restaurado num schema novo, em
 * outro shard, tem que reproduzir os mesmos dados. Um arquivo que ninguém
 * consegue restaurar é um arquivo, não uma saída.
 *
 * As tabelas vêm do **catálogo**, não de uma lista escrita à mão. Uma lista à
 * mão envelhece na primeira migração, e o que ela esquecer sai do export sem
 * ninguém notar — até o dia em que alguém precisa dele.
 */

export const VERSAO_DO_EXPORT = 1;

/** Tabelas de infraestrutura: já existem no schema novo, provisionadas. */
const FORA_DO_EXPORT = new Set(["kysely_migration", "kysely_migration_lock"]);

export interface ExportDaClinica {
	versao: number;
	geradoEm: string;
	/** Nome da tabela → linhas, na ordem em que precisam voltar. */
	tabelas: Array<{ nome: string; linhas: Record<string, unknown>[] }>;
}

/**
 * As tabelas em ordem de dependência.
 *
 * Ordenação topológica pelas chaves estrangeiras do catálogo. A alternativa
 * comum — desligar os gatilhos de FK durante a restauração — precisa de
 * privilégio de superusuário, que a clínica não tem no banco gerenciado, e
 * esconderia um export inconsistente em vez de recusá-lo.
 *
 * Autorreferência (`clinical_records.supersedes`) não entra na ordenação: ela
 * se resolve dentro da tabela, pela ordem das linhas.
 */
export async function tabelasEmOrdem(tx: TenantTx): Promise<string[]> {
	const { rows: tabelas } = await sql<{ nome: string }>`
		select table_name as nome
		from information_schema.tables
		where table_schema = current_schema() and table_type = 'BASE TABLE'
		order by table_name
	`.execute(tx);

	const { rows: arestas } = await sql<{ filho: string; pai: string }>`
		select c.conrelid::regclass::text as filho, c.confrelid::regclass::text as pai
		from pg_constraint c
		join pg_class f on f.oid = c.conrelid
		join pg_namespace n on n.oid = f.relnamespace
		where c.contype = 'f' and n.nspname = current_schema()
	`.execute(tx);

	const nomes = tabelas.map((t) => t.nome).filter((n) => !FORA_DO_EXPORT.has(n));
	const conjunto = new Set(nomes);

	const dependeDe = new Map<string, Set<string>>(nomes.map((n) => [n, new Set<string>()]));
	for (const a of arestas) {
		const filho = semSchema(a.filho);
		const pai = semSchema(a.pai);
		/** Autorreferência se resolve pela ordem das linhas, não pela das tabelas. */
		if (filho === pai) continue;
		if (conjunto.has(filho) && conjunto.has(pai)) dependeDe.get(filho)?.add(pai);
	}

	const ordem: string[] = [];
	const prontas = new Set<string>();

	while (ordem.length < nomes.length) {
		const podem = nomes.filter(
			(n) => !prontas.has(n) && [...(dependeDe.get(n) ?? [])].every((p) => prontas.has(p)),
		);
		if (podem.length === 0) {
			/**
			 * Ciclo entre tabelas. Não existe hoje, e se passar a existir o export
			 * precisa parar aqui — restaurar na ordem errada daria erro de chave
			 * estrangeira no meio, com metade da clínica dentro.
			 */
			const faltando = nomes.filter((n) => !prontas.has(n));
			throw new Error(`Ciclo de chave estrangeira entre: ${faltando.join(", ")}`);
		}
		for (const n of podem) {
			ordem.push(n);
			prontas.add(n);
		}
	}

	return ordem;
}

function semSchema(nome: string): string {
	const i = nome.lastIndexOf(".");
	return i < 0 ? nome : nome.slice(i + 1);
}

/**
 * Tudo que a clínica tem, num documento só.
 *
 * `agora` entra por parâmetro: o carimbo é do chamador, e um `now()` aqui
 * dentro faria dois exports do mesmo dado terem documentos diferentes — o que
 * atrapalha exatamente quem quer conferir se a restauração deu certo.
 */
export async function exportarClinica(tx: TenantTx, agora: Date): Promise<ExportDaClinica> {
	const ordem = await tabelasEmOrdem(tx);
	const tabelas: ExportDaClinica["tabelas"] = [];

	for (const nome of ordem) {
		const { rows } = await sql<Record<string, unknown>>`
			select * from ${sql.ref(nome)}
		`.execute(tx);
		tabelas.push({ nome, linhas: rows });
	}

	return { versao: VERSAO_DO_EXPORT, geradoEm: agora.toISOString(), tabelas };
}

export class ExportIncompativelError extends Error {
	constructor(versao: number) {
		super(
			`Export na versão ${versao}; este sistema lê a ${VERSAO_DO_EXPORT}. ` +
				"Restaure com a versão do sistema que gerou o arquivo.",
		);
		this.name = "ExportIncompativelError";
	}
}

/**
 * A volta.
 *
 * Insere na ordem do documento — que é a ordem de dependência em que ele foi
 * gerado — e **não** reordena nada: reordenar aqui seria uma segunda régua, e a
 * primeira já é a do catálogo de quem exportou.
 *
 * Recusa restaurar sobre clínica que já tem gente, pelo mesmo motivo da
 * importação do Belle: dado duplicado é indistinguível de movimento real.
 */
export async function restaurarClinica(tx: TenantTx, doc: ExportDaClinica): Promise<number> {
	if (doc.versao !== VERSAO_DO_EXPORT) throw new ExportIncompativelError(doc.versao);

	const { rows } = await sql<{ n: string }>`select count(*) as n from clients`.execute(tx);
	if (Number(rows[0]?.n ?? 0) > 0) {
		throw new Error("Esta clínica já tem dados. Restaure num schema novo.");
	}

	/**
	 * Coluna gerada não é escrita — o banco recusa, e com razão: ela é derivada.
	 * `counts_as_revenue` sai de `status`, e restaurar o valor exportado seria a
	 * única forma de uma venda cancelada voltar contando como receita.
	 *
	 * A lista sai do catálogo, como a ordem das tabelas: uma lista à mão
	 * envelheceria na primeira coluna gerada nova, e o erro só apareceria na
	 * hora em que alguém precisa restaurar.
	 */
	const geradas = await colunasGeradas(tx);
	let linhas = 0;

	for (const t of doc.tabelas) {
		const fora = geradas.get(t.nome) ?? new Set<string>();

		for (const linha of t.linhas) {
			const colunas = Object.keys(linha).filter((c) => !fora.has(c));
			if (colunas.length === 0) continue;

			await sql`
				insert into ${sql.ref(t.nome)} (${sql.join(colunas.map((c) => sql.ref(c)))})
				values (${sql.join(colunas.map((c) => valorDe(linha[c])))})
			`.execute(tx);
			linhas += 1;
		}
	}

	return linhas;
}

async function colunasGeradas(tx: TenantTx): Promise<Map<string, Set<string>>> {
	const { rows } = await sql<{ table_name: string; column_name: string }>`
		select table_name, column_name
		from information_schema.columns
		where table_schema = current_schema() and is_generated = 'ALWAYS'
	`.execute(tx);

	const mapa = new Map<string, Set<string>>();
	for (const r of rows) {
		const atual = mapa.get(r.table_name) ?? new Set<string>();
		atual.add(r.column_name);
		mapa.set(r.table_name, atual);
	}
	return mapa;
}

/**
 * `jsonb` e `bytea` voltam do JSON como objeto e como `{type:"Buffer"}`.
 *
 * Sem esta tradução o `insert` manda `[object Object]` para uma coluna `jsonb`
 * — que aceita, vira a string `"[object Object]"`, e o dado está perdido de um
 * jeito que só aparece quando alguém tenta ler.
 */
function valorDe(v: unknown): unknown {
	if (v === null || v === undefined) return null;
	if (v instanceof Date) return v;
	if (Buffer.isBuffer(v)) return v;

	if (typeof v === "object") {
		const talvezBuffer = v as { type?: string; data?: number[] };
		if (talvezBuffer.type === "Buffer" && Array.isArray(talvezBuffer.data)) {
			return Buffer.from(talvezBuffer.data);
		}
		return JSON.stringify(v);
	}

	return v;
}
