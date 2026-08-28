import {
	type ConsultaAoAcervo,
	LIMIAR_DO_ACERVO,
	type PortaDeBusca,
	type TrechoClassificado,
} from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A busca no acervo, contra o banco.
 *
 * Dois modos. Com embedding da consulta, distância de cosseno no `pgvector`.
 * Sem embedding, busca textual do Postgres — o que permite usar o acervo antes
 * de o `Embedder` estar ligado, e o que mantém a coisa funcionando se o
 * fornecedor de embedding cair.
 *
 * O piso de privacidade entra no `where`. Ele é a **primeira** defesa; o filtro
 * em `@pelevia/core` é a que sobrevive a alguém reescrever esta consulta.
 */

export interface OpcoesDeBusca {
	/** Vetor da consulta. Ausente, cai para busca textual. */
	embedding?: number[];
}

export function portaDeBusca(tx: TenantTx, opts: OpcoesDeBusca = {}): PortaDeBusca {
	return {
		async buscar(q: ConsultaAoAcervo): Promise<TrechoClassificado[]> {
			// `privacidadePermitida` nunca vem do usuário — é derivado da
			// procedência do agente. Ainda assim entra como parâmetro, não
			// concatenado.
			const permitidas = sql.join(q.privacidadePermitida.map((p) => sql`${p}::privacy_class`));

			const camada = q.agentId
				? sql`(s.agent_id is null or s.agent_id = ${q.agentId})`
				: sql`s.agent_id is null`;

			if (opts.embedding) {
				const vetor = `[${opts.embedding.join(",")}]`;
				const { rows } = await sql<TrechoClassificado>`
					select c.id, c.source_id as "sourceId", c.body, c.privacy,
					       1 - (c.embedding <=> ${vetor}::vector) as score
					from knowledge_chunks c
					join knowledge_sources s on s.id = c.source_id
					where s.state = 'indexed' and ${camada}
					  and c.privacy in (${permitidas})
					  and c.embedding is not null
					  and 1 - (c.embedding <=> ${vetor}::vector) >= ${LIMIAR_DO_ACERVO}
					order by c.embedding <=> ${vetor}::vector
					limit ${q.limite}
				`.execute(tx);
				return rows;
			}

			const { rows } = await sql<TrechoClassificado>`
				select c.id, c.source_id as "sourceId", c.body, c.privacy,
				       ts_rank(to_tsvector('portuguese', c.body),
				               plainto_tsquery('portuguese', ${q.texto})) as score
				from knowledge_chunks c
				join knowledge_sources s on s.id = c.source_id
				where s.state = 'indexed' and ${camada}
				  and c.privacy in (${permitidas})
				  and to_tsvector('portuguese', c.body) @@ plainto_tsquery('portuguese', ${q.texto})
				order by score desc
				limit ${q.limite}
			`.execute(tx);
			return rows;
		},
	};
}
