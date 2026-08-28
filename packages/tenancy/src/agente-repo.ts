import { type EspecieDeRegra, type RegraDoAgente, validarRegra } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A frota de agentes de conversa da clínica.
 *
 * `role = 'atendimento'` é a espécie: agentes que **conversam**. Os de
 * `role = 'geral'` são outra coisa — somam ao prompt-mestre, recebem capacidade
 * e leem a fila da madrugada — e continuam morando em `base-repo.ts`, com tela
 * própria em `/piloto/agentes`.
 *
 * **O que era único agora é único no canal.** Até `0036` a clínica tinha um
 * agente de conversa, garantido por um índice parcial sobre o papel. A
 * invariante que importava nunca foi "um agente": era *uma voz no mesmo
 * número*. Ela mudou de coluna — `serves_channel` — e o índice parcial continua
 * sendo quem garante, porque duas vozes no mesmo WhatsApp é o defeito que
 * ninguém percebe até uma cliente receber duas respostas.
 *
 * Nenhum deles recebe capacidade. Eles conversam: não leem agenda, não leem
 * cadastro e não marcam nada. Quando alguma ferramenta entrar, ela entra pelo
 * catálogo de `capability.ts`, uma a uma — não por prompt e não por regra.
 */

export interface AgenteDeConversa {
	id: string;
	nome: string;
	/** O que a clínica escreveu doutrinando este agente. Texto livre. */
	prompt: string;
	ligado: boolean;
	tetoDeTokens: number;
	/** Nulo usa o modelo do motor. */
	model: string | null;
	/** Motor próprio deste agente, nulo para herdar o da clínica. */
	llmEngineId: string | null;
	/** Destilado das conversas reais. Vai no pedaço estável do prompt. */
	guiaDeEstilo: string;
	/** É este que responde no WhatsApp da clínica. No máximo um. */
	atendeCanal: boolean;
}

/**
 * O prompt com que o primeiro agente nasce.
 *
 * Não é configuração da plataforma nem trilho: é um ponto de partida que a
 * clínica reescreve no primeiro dia. Nascer com o campo vazio deixaria a tela
 * pedindo um texto que ninguém sabe como começar.
 */
export const PROMPT_INICIAL = `Fale como a recepção desta clínica fala: cordial, objetiva, sem formalidade
demais e sem exclamação em toda frase. Trate a cliente por "você".

Responda em até três frases. Quando não souber, diga que a recepção confirma e
não tente adivinhar.`;

const NOME_PADRAO = "Atendimento";

const COLUNAS = sql`
	id, name, prompt, enabled, token_budget, model, llm_engine_id, style_guide, serves_channel
`;

interface LinhaDoAgente {
	id: string;
	name: string;
	prompt: string;
	enabled: boolean;
	token_budget: number;
	model: string | null;
	llm_engine_id: string | null;
	style_guide: string;
	serves_channel: boolean;
}

function daLinha(r: LinhaDoAgente): AgenteDeConversa {
	return {
		id: r.id,
		nome: r.name,
		prompt: r.prompt,
		ligado: r.enabled,
		tetoDeTokens: r.token_budget,
		model: r.model,
		llmEngineId: r.llm_engine_id,
		guiaDeEstilo: r.style_guide,
		atendeCanal: r.serves_channel,
	};
}

/**
 * Devolve o primeiro agente da clínica, criando-o se a frota estiver vazia.
 *
 * Migração cria estrutura e não semeia dado: a primeira linha nasce aqui, no
 * primeiro uso da tela, como a do gestor. O `where not exists` é a intenção; o
 * índice único parcial de `serves_channel` é a garantia contra duas requisições
 * simultâneas — com `on conflict do nothing`, a segunda simplesmente não
 * escreve e as duas leem a mesma linha.
 */
export async function garantirPrimeiroAgente(tx: TenantTx): Promise<AgenteDeConversa> {
	await sql`
		insert into agents (provenance, name, prompt, model, enabled, role, serves_channel)
		select 'tenant'::agent_provenance, ${NOME_PADRAO}, ${PROMPT_INICIAL}, null, true,
		       'atendimento', true
		where not exists (select 1 from agents where role = 'atendimento')
		on conflict do nothing
	`.execute(tx);

	const frota = await lerFrota(tx);
	const primeiro = frota[0];
	if (!primeiro) {
		/**
		 * Só acontece se o insert for recusado por outra coisa que não o conflito.
		 * Estourar é melhor que devolver um agente inventado: a tela mostraria um
		 * prompt que não está gravado em lugar nenhum.
		 */
		throw new Error("O primeiro agente não pôde ser criado nem encontrado.");
	}
	return primeiro;
}

export interface AgenteNaFrota extends AgenteDeConversa {
	/** Exemplos de estilo que chegam a ele: os dele mais os da clínica. */
	exemplos: number;
	/** Fontes indexadas que chegam a ele, pelas mesmas duas camadas. */
	acervo: number;
	/**
	 * Só as **dele**, indexadas ou não.
	 *
	 * Duas contagens da mesma tabela, e as duas são usadas: `acervo` responde
	 * "ele tem o que ler?", que é a pergunta do ensaio e da lista; esta responde
	 * "o que eu vou encontrar se clicar em Conhecimento?", que é a pergunta de um
	 * selo ao lado de uma seção. Enquanto era uma só, o selo dizia 4 e a tela
	 * abria vazia.
	 */
	acervoProprio: number;
	/** Regras ligadas. As desligadas ficam guardadas e não contam. */
	regras: number;
}

/**
 * A frota, na ordem em que ela foi criada.
 *
 * As contagens vêm em subconsulta e não por join: são três agregações sobre
 * tabelas diferentes, e um join de três daria produto cartesiano — o número de
 * exemplos multiplicado pelo de regras é o tipo de erro que passa despercebido
 * porque continua sendo um inteiro plausível.
 */
export async function lerFrota(tx: TenantTx): Promise<AgenteNaFrota[]> {
	const { rows } = await sql<
		LinhaDoAgente & {
			exemplos: string;
			acervo: string;
			acervo_proprio: string;
			regras: string;
		}
	>`
		select ${COLUNAS},
		       (select count(*) from style_examples e
		         where e.approved and (e.agent_id is null or e.agent_id = a.id)) as exemplos,
		       (select count(*) from knowledge_sources s
		         where s.state = 'indexed' and (s.agent_id is null or s.agent_id = a.id)) as acervo,
		       (select count(*) from knowledge_sources s where s.agent_id = a.id) as acervo_proprio,
		       (select count(*) from agent_rules r where r.agent_id = a.id and r.active) as regras
		from agents a
		where role = 'atendimento'
		order by created_at
	`.execute(tx);

	return rows.map((r) => ({
		...daLinha(r),
		exemplos: Number(r.exemplos),
		acervo: Number(r.acervo),
		acervoProprio: Number(r.acervo_proprio),
		regras: Number(r.regras),
	}));
}

export async function lerAgenteDeConversa(
	tx: TenantTx,
	id: string,
): Promise<AgenteDeConversa | null> {
	const { rows } = await sql<LinhaDoAgente>`
		select ${COLUNAS} from agents where id = ${id} and role = 'atendimento'
	`.execute(tx);
	const r = rows[0];
	return r ? daLinha(r) : null;
}

/** Quem responde no WhatsApp da clínica. Nulo é ninguém escolhido. */
export async function agenteDoCanal(tx: TenantTx): Promise<AgenteDeConversa | null> {
	const { rows } = await sql<LinhaDoAgente>`
		select ${COLUNAS} from agents where serves_channel
	`.execute(tx);
	const r = rows[0];
	return r ? daLinha(r) : null;
}

/**
 * Cria um agente da clínica.
 *
 * Nasce **desligado e fora do canal**: um agente novo não sabe nada ainda — sem
 * acervo próprio, sem exemplo, sem regra — e ligá-lo sozinho seria a plataforma
 * decidindo colocar no ar uma voz que ninguém ensaiou.
 */
export async function criarAgenteDeConversa(
	tx: TenantTx,
	a: { nome: string; prompt: string },
): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into agents (provenance, name, prompt, enabled, role, serves_channel)
		values ('tenant'::agent_provenance, ${a.nome}, ${a.prompt}, false, 'atendimento', false)
		returning id
	`.execute(tx);

	const id = rows[0]?.id;
	if (!id) throw new Error("agente não criado");
	return id;
}

/**
 * Grava o nome e a doutrinação.
 *
 * **O texto e o interruptor são duas escritas, e não uma.** Enquanto eram a
 * mesma, salvar o prompt carregava junto o estado do `enabled` que estava na
 * tela — e a tela que edita o texto deixou de ser a tela que liga. Um `update`
 * com os dois campos desligaria o agente toda vez que a dona corrigisse uma
 * vírgula.
 *
 * O `where role = 'atendimento'` não é redundante com o id: é o que impede este
 * caminho de escrever no gestor se um id vier trocado de uma aba aberta há
 * muito tempo.
 */
export async function salvarAgenteDeConversa(
	tx: TenantTx,
	a: { id: string; nome: string; prompt: string },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update agents set name = ${a.nome}, prompt = ${a.prompt}
		where id = ${a.id} and role = 'atendimento'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

/** Liga ou desliga o agente, sem tocar no que ele fala. */
export async function ligarAgente(
	tx: TenantTx,
	a: { id: string; ligado: boolean },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update agents set enabled = ${a.ligado}
		where id = ${a.id} and role = 'atendimento'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

/**
 * Troca quem atende o WhatsApp.
 *
 * **Duas escritas, e a ordem importa.** Um `update` só —
 * `set serves_channel = (id = $1)` — parece mais limpo e é uma corrida contra o
 * próprio índice: o Postgres confere unicidade linha a linha dentro da
 * instrução, então basta ele visitar o agente novo antes do antigo para a
 * escrita falhar por um estado que nunca chegou a existir. Apagar todos e
 * marcar um é a mesma transação e não tem essa dependência de ordem.
 */
export async function escolherQuemAtende(tx: TenantTx, id: string): Promise<boolean> {
	await sql`update agents set serves_channel = false where serves_channel`.execute(tx);

	const { rows } = await sql<{ id: string }>`
		update agents set serves_channel = true
		where id = ${id} and role = 'atendimento'
		returning id
	`.execute(tx);
	return rows.length > 0;
}

// ── as regras: o que fazer e o que não fazer ──────────────────────────

export interface RegraNaTela extends RegraDoAgente {
	id: string;
	ligada: boolean;
}

/**
 * As regras deste agente.
 *
 * `somenteLigadas` é o que vai ao prompt; a tela lê as duas, porque a regra
 * desligada é o outro lado do experimento — ela fica guardada justamente para
 * ser religada e comparada.
 */
export async function lerRegras(
	tx: TenantTx,
	agentId: string,
	opts: { somenteLigadas?: boolean } = {},
): Promise<RegraNaTela[]> {
	const so = opts.somenteLigadas ?? false;
	const { rows } = await sql<{ id: string; kind: EspecieDeRegra; body: string; active: boolean }>`
		select id, kind, body, active from agent_rules
		where agent_id = ${agentId} and (${so} = false or active)
		order by kind, ordinal, created_at
	`.execute(tx);

	return rows.map((r) => ({ id: r.id, tipo: r.kind, texto: r.body, ligada: r.active }));
}

/**
 * Acrescenta uma regra.
 *
 * O teto é conferido **contra o que já está gravado**, dentro da mesma
 * transação da escrita: contar na tela e gravar depois é a corrida que deixa
 * passar a trigésima primeira.
 */
export async function criarRegra(
	tx: TenantTx,
	a: { agentId: string; tipo: EspecieDeRegra; texto: string },
): Promise<string> {
	const { rows: contagem } = await sql<{ n: string; proximo: number }>`
		select count(*) as n, coalesce(max(ordinal), 0) + 1 as proximo
		from agent_rules where agent_id = ${a.agentId}
	`.execute(tx);

	const texto = validarRegra(a.texto, Number(contagem[0]?.n ?? 0));

	const { rows } = await sql<{ id: string }>`
		insert into agent_rules (agent_id, kind, body, ordinal)
		values (${a.agentId}, ${a.tipo}, ${texto}, ${contagem[0]?.proximo ?? 1})
		returning id
	`.execute(tx);

	const id = rows[0]?.id;
	if (!id) throw new Error("regra não criada");
	return id;
}

/** Liga ou desliga uma regra. O `agent_id` no `where` fecha a porta do id trocado. */
export async function ligarRegra(
	tx: TenantTx,
	a: { agentId: string; id: string; ligada: boolean },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update agent_rules set active = ${a.ligada}
		where id = ${a.id} and agent_id = ${a.agentId}
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export async function apagarRegra(
	tx: TenantTx,
	a: { agentId: string; id: string },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		delete from agent_rules where id = ${a.id} and agent_id = ${a.agentId}
		returning id
	`.execute(tx);
	return rows.length > 0;
}
