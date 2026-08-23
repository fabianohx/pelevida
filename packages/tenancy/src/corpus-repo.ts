import type { EstadoIngestao, PortasDeIngestao, TrechoIndexavel } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O adaptador de banco da ingestão.
 *
 * A orquestração e as regras estão em `@pelevia/core`, que não toca banco. Este
 * arquivo é a outra metade: SQL, e nada de decisão. Se aparecer um `if` aqui
 * sobre privacidade, ele está no lugar errado.
 */

export interface OpcoesDoRepo {
	/** De onde vem o texto de um link ou documento. Injetado. */
	buscar: PortasDeIngestao["buscar"];
	/**
	 * O vetor de cada trecho e o modelo que o produziu. Ausente = ingestão sem
	 * embedding, e a recuperação cai para busca textual.
	 *
	 * Injetado por dois motivos. O primeiro é o de sempre: o fornecedor ainda
	 * está em aberto. O segundo é mais importante — **se ele cair, a ingestão
	 * continua**: o trecho entra sem vetor e é recuperável por texto, em vez de
	 * a fonte inteira ficar de fora do acervo.
	 */
	vetorizar?: (textos: string[]) => Promise<{ vetores: number[][]; modelo: string }>;
}

export function portasDeIngestao(tx: TenantTx, opts: OpcoesDoRepo): PortasDeIngestao {
	return {
		buscar: opts.buscar,

		async nomesDeClientes() {
			/**
			 * Só de quem não foi anonimizada: o nome de uma cliente anonimizada é
			 * literalmente "Cliente anonimizada (protocolo)", e cruzar por ele
			 * marcaria como sensível todo documento que citasse o protocolo.
			 */
			const { rows } = await sql<{ name: string }>`
				select name from clients where anonymized_at is null
			`.execute(tx);
			return rows.map((r) => r.name);
		},

		async substituirTrechos(sourceId: string, trechos: TrechoIndexavel[]) {
			/**
			 * Apagar e inserir **na mesma transação** que o chamador abriu.
			 *
			 * Acrescentar deixaria trecho velho recuperável quando o documento
			 * encolhe. Duas transações deixariam a fonte sem trecho nenhum entre
			 * uma e outra — e a janela é justamente quando alguém consulta.
			 */
			await sql`delete from knowledge_chunks where source_id = ${sourceId}`.execute(tx);
			if (trechos.length === 0) return;

			/**
			 * A vetorização pode falhar, e falhar aqui **não** cancela a ingestão.
			 * Sem vetor o trecho ainda é achado por busca textual; sem trecho ele
			 * não é achado de jeito nenhum. A escolha entre "pior" e "ausente" é
			 * fácil, e é por isso que este `catch` engole.
			 */
			let vetores: number[][] = [];
			let modelo: string | null = null;

			if (opts.vetorizar) {
				try {
					const r = await opts.vetorizar(trechos.map((t) => t.body));
					if (r.vetores.length === trechos.length) {
						vetores = r.vetores;
						modelo = r.modelo;
					}
				} catch {
					/** Fica sem vetor. A busca textual assume. */
				}
			}

			for (const [i, t] of trechos.entries()) {
				const v = vetores[i];
				await sql`
					insert into knowledge_chunks
						(source_id, ordinal, body, privacy, embedding, embedding_model)
					values (${sourceId}, ${t.ordinal}, ${t.body}, ${t.privacy}::privacy_class,
					        ${v ? `[${v.join(",")}]` : null}::vector, ${v ? modelo : null})
				`.execute(tx);
			}
		},

		async marcarEstado(
			sourceId: string,
			estado: EstadoIngestao,
			dados?: { privacy?: "public" | "sensitive"; detalhe?: string; bytes?: number },
		) {
			await sql`
				update knowledge_sources set
					state = ${estado}::ingest_state,
					privacy = coalesce(${dados?.privacy ?? null}::privacy_class, privacy),
					state_detail = coalesce(${dados?.detalhe ?? null}, state_detail),
					bytes = coalesce(${dados?.bytes ?? null}, bytes),
					indexed_at = case when ${estado} = 'indexed' then now() else indexed_at end
				where id = ${sourceId}
			`.execute(tx);
		},
	};
}

/**
 * Quantos trechos ainda estão num modelo que não é o de hoje.
 *
 * É a consulta que dá sentido à coluna `embedding_model`: sem ela, trocar de
 * modelo é reprocessar às cegas, e uma reindexação interrompida deixa metade do
 * acervo comparando vetores de dois modelos. A comparação não falha — devolve
 * resultado ruim, que é pior.
 *
 * `null` conta: é trecho de antes de a coluna existir, ou de quando o
 * fornecedor estava fora.
 */
export async function trechosParaReprocessar(tx: TenantTx, modeloAtual: string): Promise<number> {
	const { rows } = await sql<{ n: string }>`
		select count(*) as n from knowledge_chunks
		where embedding is null or embedding_model is distinct from ${modeloAtual}
	`.execute(tx);
	return Number(rows[0]?.n ?? 0);
}
