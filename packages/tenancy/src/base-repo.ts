import type { Capability, ClassePrivacidade, EstadoIngestao, Proveniencia } from "@pelevia/core";
import { ESTADOS_EM_ANDAMENTO } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A base de IA, para as telas: acervo, agentes e execuções.
 *
 * Só leitura e escrita de configuração. Ingestão e execução já têm seus
 * caminhos (`corpus-repo`, `agents`), e duplicá-los aqui daria dois lugares
 * onde a privacidade é decidida.
 */

/**
 * O estado e a classe vêm de `@pelevia/core`, não são reescritos aqui.
 *
 * Eram: `"pending" | "indexing" | "ready" | ...` e `... | "internal" | ...`.
 * Nenhum desses três valores existe no banco — o enum sempre foi o vocabulário
 * do core. A tela mapeava `Record<EstadoDaFonte, string>`, o que parece
 * exaustivo e não era: toda fonte de fato indexada caía fora do mapa e o rótulo
 * saía vazio. Ninguém viu porque nada nunca tirou uma fonte de `pending`.
 *
 * Um vocabulário só, e o teste de integração confere contra `pg_enum`.
 */
export type EstadoDaFonte = EstadoIngestao;
export type ClasseDePrivacidade = ClassePrivacidade;
/**
 * `faq` entrou em `0035`: o par pergunta/resposta que a clínica escreve à mão.
 * É acervo como as outras — mesma classificação, mesmo vetor, mesma busca —, e
 * é por isso que é espécie e não tabela.
 */
export type EspecieDeFonte = "prompt" | "link" | "document" | "faq";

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
	/**
	 * Comparava com `'indexing'`, que **não existe no enum**. Postgres não
	 * ignora: `invalid input value for enum ingest_state`. O botão "Ler de novo"
	 * dava 500 desde o dia em que foi escrito, e nenhum teste chamou esta função
	 * — os que existiam escreviam SQL cru com os nomes certos.
	 *
	 * A lista vem do core, junto da que a tela usa para desabilitar o botão.
	 */
	const { rows } = await sql<{ id: string }>`
		update knowledge_sources
		set state = 'pending', state_detail = null
		where id = ${sourceId}
		  and state <> all(${sql.val([...ESTADOS_EM_ANDAMENTO])}::ingest_state[])
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export interface FonteParaCriar {
	especie: EspecieDeFonte;
	titulo: string;
	/** URL, para `link`. */
	localizador?: string | null;
	/** Texto colado, para `prompt`. */
	corpo?: string | null;
	/** Nulo é a camada global — o que todo agente sabe. */
	agentId?: string | null;
}

/**
 * Cadastra uma fonte, sempre em `pending`.
 *
 * **Nunca em `indexed`, e não existe parâmetro para isso.** A fonte só vira
 * recuperável passando pelo classificador, e quem a leva até lá é o worker. Um
 * atalho aqui seria exatamente o que a regra 9 proíbe: documento subido pela
 * clínica virando alcançável pelo modelo sem ter sido classificado.
 *
 * A privacidade nasce `unclassified` pelo padrão da coluna, e o `check` da
 * tabela recusa `indexed` enquanto ela for isso.
 */
export async function criarFonte(tx: TenantTx, f: FonteParaCriar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into knowledge_sources (agent_id, kind, title, locator, body, state)
		values (${f.agentId ?? null}, ${f.especie}::knowledge_kind, ${f.titulo},
		        ${f.localizador ?? null}, ${f.corpo ?? null}, 'pending')
		returning id
	`.execute(tx);

	const id = rows[0]?.id;
	if (!id) throw new Error("fonte não criada");
	return id;
}

/**
 * As fontes que o worker tem que ler agora.
 *
 * `for update skip locked` é o que deixa dois workers rodarem sem brigar: cada
 * um trava as linhas que pegou e o outro simplesmente pula. Sem isso, subir uma
 * segunda instância faria as duas ingerirem a mesma fonte, e a corrida seria na
 * troca de trechos — onde uma apaga o que a outra acabou de inserir.
 */
export async function fontesNaFila(tx: TenantTx, limite: number): Promise<FonteDaFila[]> {
	const { rows } = await sql<{
		id: string;
		kind: EspecieDeFonte;
		title: string;
		locator: string | null;
		body: string | null;
	}>`
		select id, kind, title, locator, body
		from knowledge_sources
		where state = 'pending'
		order by created_at
		limit ${limite}
		for update skip locked
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		kind: r.kind,
		title: r.title,
		locator: r.locator,
		body: r.body,
	}));
}

export interface FonteDaFila {
	id: string;
	kind: EspecieDeFonte;
	title: string;
	locator: string | null;
	body: string | null;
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

/**
 * Os agentes da tela de piloto automático.
 *
 * O de atendimento fica de fora: ele tem tela própria, não recebe capacidade e
 * não é editado aqui. Duas telas escrevendo a mesma linha é como um prompt
 * salvo numa some na outra.
 */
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
		where a.role = 'geral'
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

// ── gravar o que o agente gastou ──────────────────────────────────────

/**
 * O id do agente embutido, criando a linha na primeira vez.
 *
 * `agent_runs.agent_id` referencia `agents.id`, então sem esta linha o gestor
 * roda e não consegue registrar o que gastou — e custo que não é registrado é
 * custo que não aparece na conta da clínica.
 *
 * **Aqui, e não numa migração.** Semear dado numa migração faz todo schema
 * recém-provisionado nascer não-vazio, e o restore de um export passa a
 * encontrar a linha do gestor onde esperava um schema limpo: `unique` violado
 * em `builtin_key`, com a única saída sendo apagar tabelas que são
 * append-only por gatilho. Estrutura é da migração; a primeira linha é do
 * primeiro uso.
 *
 * `builtin_key` e não o nome: nome é texto que um dia alguém traduz, e a
 * execução ficaria órfã sem ninguém notar — `agent_runs` só reclama de id
 * inválido, não de id trocado.
 */
export async function garantirAgenteEmbutido(
	tx: TenantTx,
	chave: string,
	nome: string,
): Promise<string | null> {
	await sql`
		insert into agents (provenance, builtin_key, name, prompt, model, enabled)
		values ('builtin'::agent_provenance, ${chave}, ${nome}, '', null, true)
		on conflict (builtin_key) do nothing
	`.execute(tx);

	/**
	 * O `select` depois do `insert` e não `returning`: com `do nothing` o
	 * `returning` volta vazio quando a linha já existia, que é o caso comum.
	 *
	 * Nulo quer dizer desligado — a clínica pode ter desligado o agente
	 * embutido, e quem chama trata isso como "não roda", não como erro.
	 */
	const { rows } = await sql<{ id: string }>`
		select id from agents where builtin_key = ${chave} and enabled
	`.execute(tx);
	return rows[0]?.id ?? null;
}

/**
 * Quanto esta clínica já gastou de IA no mês corrente, em milicentavos.
 *
 * O mês é o civil da clínica, e o fuso vem de quem chama: uma execução da
 * madrugada do dia 1º em São Paulo é do mês novo, e em UTC ainda é do velho —
 * o que faria o teto do mês fechar um dia adiantado, todo mês.
 */
export async function gastoDoMes(tx: TenantTx, fuso: string): Promise<number> {
	const { rows } = await sql<{ total: string }>`
		select coalesce(sum(cost_millicents), 0)::text as total
		from agent_runs
		where date_trunc('month', started_at at time zone ${fuso})
		    = date_trunc('month', now() at time zone ${fuso})
	`.execute(tx);
	return Number(rows[0]?.total ?? 0);
}

export interface ExecucaoParaGravar {
	agentId: string;
	outcome: "ok" | "budget_exceeded" | "error" | "blocked";
	tokensIn: number;
	tokensOut: number;
	custoMillicents: number;
	detalhe: Record<string, unknown>;
	chamadas: ReadonlyArray<{
		capability: string;
		args: unknown;
		permitted: boolean;
		outcome: string;
	}>;
}

/**
 * Grava a execução e as chamadas que ela tentou.
 *
 * **As recusadas entram junto.** Uma chamada bloqueada descartada é sinal
 * perdido: um prompt de clínica tentando repetidamente alcançar um trilho é
 * exatamente o que se quer enxergar no log, e é invisível se só o que passou
 * for gravado.
 */
export async function gravarExecucao(tx: TenantTx, e: ExecucaoParaGravar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into agent_runs
			(agent_id, finished_at, outcome, tokens_in, tokens_out, cost_millicents, detail)
		values (${e.agentId}, now(), ${e.outcome}, ${e.tokensIn}, ${e.tokensOut},
		        ${e.custoMillicents}, ${JSON.stringify(e.detalhe)}::jsonb)
		returning id
	`.execute(tx);

	const runId = rows[0]?.id as string;
	if (e.chamadas.length === 0) return runId;

	await sql`
		insert into agent_tool_calls (run_id, capability, args, permitted, outcome)
		select ${runId}::uuid, c.capability, c.args::jsonb, c.permitted, c.outcome
		from unnest(
			${e.chamadas.map((c) => c.capability)}::text[],
			${e.chamadas.map((c) => JSON.stringify(c.args ?? {}))}::text[],
			${e.chamadas.map((c) => c.permitted)}::boolean[],
			${e.chamadas.map((c) => c.outcome)}::text[]
		) as c(capability, args, permitted, outcome)
	`.execute(tx);

	return runId;
}
