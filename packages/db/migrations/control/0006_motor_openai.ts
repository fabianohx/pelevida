import type { Kysely } from "kysely";
import { sql } from "kysely";

/**
 * O catálogo passa a aceitar motores no formato `/chat/completions`.
 *
 * `0005` aceitava só `anthropic`, e o comentário dizia por quê: era o único
 * adaptador de chat que existia, e banco recusando é melhor que configuração
 * que estoura na primeira noite. Agora o adaptador existe
 * (`packages/adapters/src/openai/llm.ts`), então a linha muda.
 *
 * `openai` é o nome do **formato**, não do fornecedor. A mesma linha atende
 * OpenAI, GLM, Kimi, Together e um servidor local — o que muda é `base_url`.
 *
 * Alargar um `check` é permissivo por construção: toda linha que passava
 * continua passando, então não há o ciclo de três releases da regra 8. O que
 * pediria o ciclo é o contrário — estreitar.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await sql`
		alter table llm_engines drop constraint llm_engines_kind_conhecido
	`.execute(db);

	await sql`
		alter table llm_engines add constraint llm_engines_kind_conhecido
			check (kind in ('anthropic', 'openai'))
	`.execute(db);
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	/**
	 * Estreitar de volta com linha `openai` gravada faria o `add constraint`
	 * falhar no meio do rollback. Aposentar primeiro é o que deixa a volta
	 * possível — e `retired` é o que o próprio catálogo já usa para "existiu,
	 * não serve mais", porque a execução de ontem ainda aponta para ele.
	 */
	await sql`delete from llm_engines where kind = 'openai'`.execute(db);
	await sql`
		alter table llm_engines drop constraint llm_engines_kind_conhecido
	`.execute(db);
	await sql`
		alter table llm_engines add constraint llm_engines_kind_conhecido
			check (kind in ('anthropic'))
	`.execute(db);
}
