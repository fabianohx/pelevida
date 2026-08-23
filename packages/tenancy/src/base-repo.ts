import type { Capability, Proveniencia } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A base de IA, para as telas: acervo, agentes e execuções.
 *
 * Só leitura e escrita de configuração. Ingestão e execução já têm seus
 * caminhos (`corpus-repo`, `agents`), e duplicá-los aqui daria dois lugares
 * onde a privacidade é decidida.
 */

export type EstadoDaFonte = "pending" | "indexing" | "ready" | "quarantined" | "failed";
export type ClasseDePrivacidade = "public" | "internal" | "sensitive" | "unclassified";
export type EspecieDeFonte = "prompt" | "link" | "document";

export interface FonteDoAcervo {
	id: string;
	agentId: string | null;
	especie: EspecieDeFonte;
	titulo: string;
	localizador: string | null;
	corpo: string | null;
	estado: EstadoDaFonte;
	privacidade: ClasseDePrivacidade;
	/** Por que foi para a quarentena, em palavras que a clínica resolve. */
	detalhe: string | null;
	trechos: number;
	criadaEm: Date;
	indexadaEm: Date | null;
}

/**
 * O acervo, com o número de trechos por fonte.
 *
 * O número aparece na tela porque é a única prova de que a ingestão funcionou:
 * um documento `ready` com zero trechos é um PDF de imagem que ninguém
 * conseguiu ler, e sem a contagem ele parece perfeito.
 */
export async function lerAcervo(tx: TenantTx, agentId?: string | null): Promise<FonteDoAcervo[]> {
	const { rows } = await sql<{
		id: string;
		agent_id: string | null;
		kind: EspecieDeFonte;
		title: string;
		locator: string | null;
		body: string | null;
		state: EstadoDaFonte;
		privacy: ClasseDePrivacidade;
		state_detail: string | null;
		trechos: string;
		created_at: Date;
		indexed_at: Date | null;
	}>`
		select s.id, s.agent_id, s.kind, s.title, s.locator, s.body, s.state, s.privacy,
		       s.state_detail, s.created_at, s.indexed_at,
		       (select count(*) from knowledge_chunks c where c.source_id = s.id) as trechos
		from knowledge_sources s
		where ${
			agentId === undefined
				? sql`true`
				: agentId === null
					? sql`s.agent_id is null`
					: sql`s.agent_id = ${agentId}`
		}
		order by s.kind, s.created_at desc
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		agentId: r.agent_id,
		especie: r.kind,
		titulo: r.title,
		localizador: r.locator,
		corpo: r.body,
		estado: r.state,
		privacidade: r.privacy,
		detalhe: r.state_detail,
		trechos: Number(r.trechos),
		criadaEm: new Date(r.created_at),
		indexadaEm: r.indexed_at ? new Date(r.indexed_at) : null,
	}));
}

/**
 * Marca a fonte para reindexar **sem apagar os trechos velhos**.
 *
 * O critério é que reindexar não deixe a versão anterior quebrada enquanto
 * roda. Apagar antes daria uma janela — minutos, talvez — em que o agente
 * responde sem saber nada daquele documento, e ninguém liga os dois fatos.
 * Os trechos antigos só saem quando os novos entram, no caminho de ingestão.
 */
export async function marcarParaReindexar(tx: TenantTx, sourceId: string): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update knowledge_sources
		set state = 'pending', state_detail = null
		where id = ${sourceId} and state <> 'indexing'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

// ── agentes ───────────────────────────────────────────────────────────

export interface AgenteNaTela {
	id: string;
	proveniencia: Proveniencia;
	builtinKey: string | null;
	nome: string;
	prompt: string;
	ligado: boolean;
	tetoDeTokens: number;
	capacidades: Capability[];
	fontes: number;
	criadoEm: Date;
}

export async function lerAgentes(tx: TenantTx): Promise<AgenteNaTela[]> {
	const { rows } = await sql<{
		id: string;
		provenance: Proveniencia;
		builtin_key: string | null;
		name: string;
		prompt: string;
		enabled: boolean;
		token_budget: number;
		capacidades: Capability[] | null;
		fontes: string;
		created_at: Date;
	}>`
		select a.id, a.provenance, a.builtin_key, a.name, a.prompt, a.enabled, a.token_budget,
		       a.created_at,
		       array_remove(array_agg(distinct c.capability), null) as capacidades,
		       (select count(*) from knowledge_sources s where s.agent_id = a.id) as fontes
		from agents a
		left join agent_capabilities c on c.agent_id = a.id
		group by a.id
		order by a.provenance, a.name
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		proveniencia: r.provenance,
		builtinKey: r.builtin_key,
		nome: r.name,
		prompt: r.prompt,
		ligado: r.enabled,
		tetoDeTokens: r.token_budget,
		capacidades: r.capacidades ?? [],
		fontes: Number(r.fontes),
		criadoEm: new Date(r.created_at),
	}));
}

export interface AgenteParaCriar {
	nome: string;
	prompt: string;
	capacidades: readonly Capability[];
	tetoDeTokens: number;
}

/**
 * Cria um agente da clínica.
 *
 * `provenance = 'tenant'` está cravado: não há parâmetro para criar um
 * embutido, e o `check` da tabela recusaria de qualquer forma. Uma clínica que
 * se declara embutida herdaria capacidades que a plataforma nunca concede.
 */
export async function criarAgente(tx: TenantTx, a: AgenteParaCriar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into agents (provenance, name, prompt, token_budget)
		values ('tenant', ${a.nome}, ${a.prompt}, ${a.tetoDeTokens})
		returning id
	`.execute(tx);

	const id = rows[0]?.id as string;
	for (const c of a.capacidades) {
		await sql`
			insert into agent_capabilities (agent_id, capability) values (${id}, ${c})
			on conflict do nothing
		`.execute(tx);
	}
	return id;
}

/** Edita um agente da clínica. Embutido é somente leitura, e o `where` garante. */
export async function editarAgente(
	tx: TenantTx,
	id: string,
	a: Pick<AgenteParaCriar, "nome" | "prompt" | "tetoDeTokens"> & { ligado: boolean },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update agents
		set name = ${a.nome}, prompt = ${a.prompt}, token_budget = ${a.tetoDeTokens},
		    enabled = ${a.ligado}
		where id = ${id} and provenance = 'tenant'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export async function trocarCapacidades(
	tx: TenantTx,
	agentId: string,
	capacidades: readonly Capability[],
): Promise<void> {
	await sql`delete from agent_capabilities where agent_id = ${agentId}`.execute(tx);
	for (const c of capacidades) {
		await sql`
			insert into agent_capabilities (agent_id, capability) values (${agentId}, ${c})
		`.execute(tx);
	}
}

// ── o log de execução ─────────────────────────────────────────────────

export interface ChamadaNoLog {
	capacidade: string;
	argumentos: unknown;
	recusada: boolean;
	motivo: string | null;
	quando: Date;
}

export interface ExecucaoNoLog {
	id: string;
	agentId: string;
	agente: string;
	iniciadaEm: Date;
	terminadaEm: Date | null;
	estado: string;
	tokensEntrada: number;
	tokensSaida: number;
	custoMillicents: number;
	erro: string | null;
	chamadas: ChamadaNoLog[];
}

/**
 * O que cada agente fez.
 *
 * As chamadas recusadas vêm junto, e são o motivo de a tela existir: é aqui que
 * um prompt brigando com um trilho fica visível. Sem elas, a briga acontece em
 * silêncio e a clínica só descobre quando o agente "não faz o que eu pedi".
 */
export async function lerExecucoes(tx: TenantTx, limite = 50): Promise<ExecucaoNoLog[]> {
	const { rows } = await sql<{
		id: string;
		agent_id: string;
		agente: string;
		started_at: Date;
		finished_at: Date | null;
		outcome: string | null;
		tokens_in: number;
		tokens_out: number;
		cost_millicents: string;
		detail: Record<string, unknown>;
	}>`
		select r.id, r.agent_id, a.name as agente, r.started_at, r.finished_at, r.outcome,
		       r.tokens_in, r.tokens_out, r.cost_millicents, r.detail
		from agent_runs r
		join agents a on a.id = r.agent_id
		order by r.started_at desc
		limit ${limite}
	`.execute(tx);

	if (rows.length === 0) return [];

	const chamadas = await sql<{
		run_id: string;
		capability: string;
		args: unknown;
		permitted: boolean;
		outcome: string | null;
		called_at: Date;
	}>`
		select run_id, capability, args, permitted, outcome, called_at
		from agent_tool_calls
		where run_id = any(${rows.map((r) => r.id)}::uuid[])
		order by called_at
	`.execute(tx);

	const porExecucao = new Map<string, ChamadaNoLog[]>();
	for (const c of chamadas.rows) {
		const lista = porExecucao.get(c.run_id) ?? [];
		lista.push({
			capacidade: c.capability,
			argumentos: c.args,
			/**
			 * `permitted` é o campo do banco e diz o contrário: a tela fala em
			 * recusa porque é o que a clínica está procurando na lista.
			 */
			recusada: !c.permitted,
			motivo: c.outcome,
			quando: new Date(c.called_at),
		});
		porExecucao.set(c.run_id, lista);
	}

	return rows.map((r) => ({
		id: r.id,
		agentId: r.agent_id,
		agente: r.agente,
		iniciadaEm: new Date(r.started_at),
		terminadaEm: r.finished_at ? new Date(r.finished_at) : null,
		/** `null` é execução ainda rodando; a tela tem rótulo para isso. */
		estado: r.outcome ?? "running",
		tokensEntrada: r.tokens_in,
		tokensSaida: r.tokens_out,
		custoMillicents: Number(r.cost_millicents),
		/**
		 * `detail` é jsonb e guarda o que deu errado sob `erro`. A tela quer uma
		 * frase, não o objeto — e objeto renderizado vira "[object Object]".
		 */
		erro: typeof r.detail?.erro === "string" ? r.detail.erro : null,
		chamadas: porExecucao.get(r.id) ?? [],
	}));
}

export interface CustoDoMes {
	mes: string;
	execucoes: number;
	custoMillicents: number;
}

/**
 * Custo por mês.
 *
 * Existe **antes** de alguém pedir, porque quando alguém pede a margem já foi.
 * Decisão 14 é preço único; agente é custo variável, e a única forma de os dois
 * conviverem é este número estar visível desde o primeiro dia.
 */
export async function lerCustoPorMes(tx: TenantTx, meses = 6): Promise<CustoDoMes[]> {
	const { rows } = await sql<{ mes: string; execucoes: string; custo: string }>`
		select to_char(date_trunc('month', started_at), 'YYYY-MM') as mes,
		       count(*) as execucoes,
		       coalesce(sum(cost_millicents), 0) as custo
		from agent_runs
		where started_at >= date_trunc('month', now()) - make_interval(months => ${meses})
		group by 1
		order by 1 desc
	`.execute(tx);

	return rows.map((r) => ({
		mes: r.mes,
		execucoes: Number(r.execucoes),
		custoMillicents: Number(r.custo),
	}));
}
