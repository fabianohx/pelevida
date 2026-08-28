import {
	LIMIAR_DA_LEMBRANCA,
	LIMIAR_DO_EXEMPLO,
	type MensagemGravada,
	type QuemFalou,
} from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A conversa: o que foi dito, o que virou resumo e o que ensina o jeito de
 * falar.
 *
 * O agente em si mora em `agente-repo.ts` — a frota, as regras e quem atende o
 * canal. Aqui é a outra metade: a conversa que ele tem, e o material de estilo
 * que ele lê antes de responder.
 *
 * **Estilo e acervo são de duas camadas.** `agent_id` nulo é da clínica e chega
 * a todo agente; preenchido é privado de um e **soma**. O filtro
 * `(agent_id is null or agent_id = ...)` aparece em toda leitura de estilo pelo
 * mesmo motivo que aparece na busca do acervo: é onde o erro é invisível — um
 * exemplo que vaza de um agente para outro não falha, só ensina o tom errado.
 */

// ── a conversa ────────────────────────────────────────────────────────

export type CanalDaConversa = "ensaio" | "whatsapp_cloud" | "whatsapp_qr";
export type OrigemDaConversa = "ensaio" | "real";

export interface ConversaAberta {
	id: string;
	resumo: string;
	resumoAte: number;
	/** O próximo ordinal livre. Uma conversa nova começa em 1. */
	proximoOrdinal: number;
	/** Nula quando é número desconhecido, ou ensaio sem cliente escolhida. */
	clientId: string | null;
	/** Preenchido quando alguém encerrou. Só encerrada entra na memória longa. */
	encerradaEm: Date | null;
}

export interface ParaAbrirConversa {
	/**
	 * De quem é esta conversa.
	 *
	 * Nulo é o que já estava gravado de quando havia um agente só. Sem ele,
	 * `ultimoEnsaio` traria o ensaio do agente vizinho e a dona continuaria uma
	 * conversa que não é a dela — sem nada na tela indicando a troca.
	 */
	agentId?: string | null;
	clientId?: string | null;
	telefone?: string | null;
	canal: CanalDaConversa;
	origem: OrigemDaConversa;
	criadoPor?: string | null;
}

/**
 * Abre uma conversa nova.
 *
 * **Não retoma sozinha.** Quem decide se esta mensagem continua a conversa de
 * ontem ou começa outra é quem chama: no ensaio, a tela guarda o id e o botão de
 * recomeçar o descarta; no WhatsApp (fase 3), a regra será de janela de tempo. Um
 * "retomar automático" escondido aqui faria as duas telas herdarem uma política
 * que nenhuma das duas escreveu.
 */
export async function abrirConversa(tx: TenantTx, c: ParaAbrirConversa): Promise<ConversaAberta> {
	const { rows } = await sql<{ id: string }>`
		insert into conversations (agent_id, client_id, phone_e164, channel, origin, created_by)
		values (${c.agentId ?? null}, ${c.clientId ?? null}, ${c.telefone ?? null}, ${c.canal},
		        ${c.origem}, ${c.criadoPor ?? null})
		returning id
	`.execute(tx);

	return {
		id: rows[0]?.id as string,
		resumo: "",
		resumoAte: 0,
		proximoOrdinal: 1,
		clientId: c.clientId ?? null,
		encerradaEm: null,
	};
}

/** Estado da conversa, sem as mensagens. É o que basta para gravar a próxima. */
export async function lerConversa(tx: TenantTx, id: string): Promise<ConversaAberta | null> {
	const { rows } = await sql<{
		id: string;
		summary: string;
		summary_through: number;
		ultimo: number | null;
		client_id: string | null;
		closed_at: Date | null;
	}>`
		select c.id, c.summary, c.summary_through, c.client_id, c.closed_at,
		       (select max(ordinal) from conversation_messages m where m.conversation_id = c.id) as ultimo
		from conversations c where c.id = ${id}
	`.execute(tx);

	const r = rows[0];
	if (!r) return null;

	return {
		id: r.id,
		resumo: r.summary,
		resumoAte: Number(r.summary_through),
		proximoOrdinal: Number(r.ultimo ?? 0) + 1,
		clientId: r.client_id,
		encerradaEm: r.closed_at,
	};
}

export async function lerMensagens(tx: TenantTx, id: string): Promise<MensagemGravada[]> {
	const { rows } = await sql<{ ordinal: number; role: QuemFalou; body: string }>`
		select ordinal, role, body from conversation_messages
		where conversation_id = ${id} order by ordinal
	`.execute(tx);

	return rows.map((r) => ({ ordinal: Number(r.ordinal), quem: r.role, texto: r.body }));
}

/**
 * Grava uma mensagem e adianta o relógio da conversa.
 *
 * O ordinal vem de quem chama, e não de um `max(ordinal) + 1` aqui dentro: as
 * duas mensagens de um turno — a da cliente e a resposta — são gravadas na mesma
 * transação, e calcular o próximo por dentro daria o mesmo número às duas. O
 * `unique (conversation_id, ordinal)` é o que garante que um erro desses estoure
 * em vez de embaralhar a conversa em silêncio.
 */
export async function gravarTurno(
	tx: TenantTx,
	m: { conversaId: string; ordinal: number; quem: QuemFalou; texto: string },
): Promise<void> {
	await sql`
		insert into conversation_messages (conversation_id, ordinal, role, body)
		values (${m.conversaId}, ${m.ordinal}, ${m.quem}, ${m.texto})
	`.execute(tx);

	await sql`update conversations set last_at = now() where id = ${m.conversaId}`.execute(tx);
}

/**
 * Guarda o resumo novo e até onde ele cobre.
 *
 * Os dois campos numa escrita só. Gravar o texto sem o alcance deixaria a
 * conversa achando que o resumo cobre menos do que cobre, e a próxima rodada
 * resumiria de novo o mesmo pedaço — pagando duas vezes para dizer a mesma coisa.
 */
export async function salvarResumo(
	tx: TenantTx,
	r: { conversaId: string; texto: string; ate: number },
): Promise<void> {
	await sql`
		update conversations set summary = ${r.texto}, summary_through = ${r.ate}
		where id = ${r.conversaId}
	`.execute(tx);
}

/**
 * Apaga as conversas de uma cliente.
 *
 * Chamado pelo pedido de exclusão da LGPD, **inclusive no caminho de
 * anonimização**. Conversa não é prontuário: não está sob a guarda de 20 anos do
 * CFM, e anonimizar a ficha deixando no banco tudo o que a pessoa escreveu é
 * fingir que apagou. O `on delete cascade` cobre o caminho de apagar a ficha
 * inteira; esta função cobre o outro.
 */
export async function apagarConversasDaCliente(tx: TenantTx, clientId: string): Promise<number> {
	const { rows } = await sql<{ id: string }>`
		delete from conversations where client_id = ${clientId} returning id
	`.execute(tx);
	return rows.length;
}

/**
 * Quanto o **atendimento** gastou no mês, em milicentavos.
 *
 * Conta própria, separada de `gastoDoMes`. Um teto só faria a conversa da tarde
 * apagar a varredura da madrugada — ou o contrário, e aí a clínica acorda sem
 * Radar porque alguém ensaiou demais no dia anterior. Duas contas, dois tetos.
 *
 * O mês é o civil da clínica, e o fuso vem de quem chama: uma execução da
 * madrugada do dia 1º em São Paulo é do mês novo, e em UTC ainda é do velho.
 */
export async function gastoDoMesDoAtendimento(tx: TenantTx, fuso: string): Promise<number> {
	const { rows } = await sql<{ total: string }>`
		select coalesce(sum(r.cost_millicents), 0)::text as total
		from agent_runs r
		join agents a on a.id = r.agent_id and a.role = 'atendimento'
		where date_trunc('month', r.started_at at time zone ${fuso})
		    = date_trunc('month', now() at time zone ${fuso})
	`.execute(tx);
	return Number(rows[0]?.total ?? 0);
}

/**
 * A última conversa de ensaio, para a tela não recomeçar do zero a cada F5.
 *
 * `origin = 'ensaio'` e nada mais: a tela de ensaio não alcança conversa de
 * cliente nenhuma, nem por engano, nem por id chutado na URL — ela não recebe
 * id nenhum, só este.
 */
export async function ultimoEnsaio(tx: TenantTx, agentId: string): Promise<string | null> {
	const { rows } = await sql<{ id: string }>`
		select id from conversations where origin = 'ensaio' and agent_id = ${agentId}
		order by last_at desc limit 1
	`.execute(tx);
	return rows[0]?.id ?? null;
}

// ── o jeito de falar ──────────────────────────────────────────────────

export interface ExemploNaTela {
	id: string;
	pergunta: string;
	resposta: string;
	classe: string;
	aprovado: boolean;
	fixado: boolean;
	origem: "import" | "manual";
	/** Falso enquanto o worker não vetorizou. Sem vetor, não é recuperável. */
	indexado: boolean;
}

export interface ParaGravar {
	/** Nulo grava na camada da clínica, que todo agente herda. */
	agentId?: string | null;
	pergunta: string;
	resposta: string;
	classe: string;
	origem: "import" | "manual";
}

/**
 * Guarda os pares lidos de um export.
 *
 * Já chegam anonimizados e filtrados — quem faz isso é `parearDialogos`, em
 * `packages/core`, antes de o texto encostar no banco. Aqui não há filtro
 * nenhum de propósito: um segundo filtro no caminho de escrita daria a impressão
 * de que o primeiro é opcional.
 */
export async function gravarExemplos(tx: TenantTx, pares: readonly ParaGravar[]): Promise<number> {
	if (pares.length === 0) return 0;

	/**
	 * Um `insert` só, e não um por par.
	 *
	 * Um export de conversa vira dezenas de pares, e um `insert` por par são
	 * dezenas de idas ao banco dentro do mesmo request — a pessoa esperando a
	 * tela enquanto a rede faz o trabalho que uma consulta faria.
	 */
	const linhas = sql.join(
		pares.map(
			(p) => sql`(${p.agentId ?? null}, ${p.pergunta}, ${p.resposta}, ${p.classe}, ${p.origem})`,
		),
	);

	await sql`
		insert into style_examples (agent_id, ask, reply, subject_class, source) values ${linhas}
	`.execute(tx);

	return pares.length;
}

export async function lerExemplos(
	tx: TenantTx,
	agentId: string,
	limite = 200,
): Promise<ExemploNaTela[]> {
	const { rows } = await sql<{
		id: string;
		ask: string;
		reply: string;
		subject_class: string;
		approved: boolean;
		pinned: boolean;
		source: "import" | "manual";
		indexado: boolean;
	}>`
		select id, ask, reply, subject_class, approved, pinned, source,
		       (embedding is not null) as indexado
		from style_examples
		where agent_id is null or agent_id = ${agentId}
		order by pinned desc, created_at desc
		limit ${limite}
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		pergunta: r.ask,
		resposta: r.reply,
		classe: r.subject_class,
		aprovado: r.approved,
		fixado: r.pinned,
		origem: r.source,
		indexado: r.indexado,
	}));
}

/**
 * Os que vão **fixos** no prompt, no pedaço que o cache serve barato.
 *
 * Poucos e escolhidos por gente. Muitos exemplos fixos empurrariam o prompt
 * inteiro para cima do teto de token sem melhorar o tom — depois de meia dúzia,
 * o modelo já entendeu o jeito.
 */
export async function exemplosFixos(
	tx: TenantTx,
	agentId: string,
	limite = 6,
): Promise<ExemploNaTela[]> {
	const { rows } = await sql<{ id: string; ask: string; reply: string; subject_class: string }>`
		select id, ask, reply, subject_class from style_examples
		where approved and pinned and (agent_id is null or agent_id = ${agentId})
		order by created_at
		limit ${limite}
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		pergunta: r.ask,
		resposta: r.reply,
		classe: r.subject_class,
		aprovado: true,
		fixado: true,
		origem: "import" as const,
		indexado: true,
	}));
}

export async function trocarExemplo(
	tx: TenantTx,
	id: string,
	campos: { aprovado?: boolean; fixado?: boolean },
): Promise<void> {
	if (campos.aprovado !== undefined) {
		await sql`update style_examples set approved = ${campos.aprovado} where id = ${id}`.execute(tx);
	}
	if (campos.fixado !== undefined) {
		await sql`update style_examples set pinned = ${campos.fixado} where id = ${id}`.execute(tx);
	}
}

export async function apagarExemplo(tx: TenantTx, id: string): Promise<void> {
	await sql`delete from style_examples where id = ${id}`.execute(tx);
}

/** Os nomes do cadastro, para a anonimização pegar cliente citada no meio da frase. */
export async function nomesDeClientes(tx: TenantTx, limite = 5_000): Promise<string[]> {
	const { rows } = await sql<{ name: string }>`
		select name from clients where name is not null limit ${limite}
	`.execute(tx);
	return rows.map((r) => r.name);
}

/** O guia destilado, que vai no pedaço estável do prompt. */
export async function salvarGuiaDeEstilo(tx: TenantTx, id: string, guia: string): Promise<void> {
	await sql`
		update agents set style_guide = ${guia} where id = ${id} and role = 'atendimento'
	`.execute(tx);
}

// ── encerrar, e o que isso significa ──────────────────────────────────

/**
 * Encerra a conversa.
 *
 * **É este clique que autoriza a memória de longo prazo.** Enquanto aberta, a
 * conversa existe só para si mesma; encerrada, ela passa a poder ser recuperada
 * numa conversa futura daquela cliente. Sem esse marco, uma conversa em
 * andamento — com metade do assunto ainda por vir — seria recuperada como se
 * fosse história resolvida.
 *
 * Encerrar duas vezes não muda a data: o `where closed_at is null` guarda o
 * primeiro carimbo, que é o que aconteceu de verdade.
 */
export async function encerrarConversa(tx: TenantTx, id: string): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update conversations set closed_at = now()
		where id = ${id} and closed_at is null
		returning id
	`.execute(tx);
	return rows.length > 0;
}

/** Amarra a conversa a uma cliente, ou desamarra. Só enquanto ela está aberta. */
export async function vincularCliente(
	tx: TenantTx,
	id: string,
	clientId: string | null,
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update conversations set client_id = ${clientId}
		where id = ${id} and closed_at is null
		returning id
	`.execute(tx);
	return rows.length > 0;
}

export interface ClienteParaEnsaio {
	id: string;
	nome: string;
}

/**
 * As clientes que o ensaio pode encarnar.
 *
 * Anonimizada fica de fora: a ficha existe por causa da guarda do prontuário, e
 * não há mais ninguém ali para conversar.
 */
export async function clientesParaEnsaio(tx: TenantTx, limite = 500): Promise<ClienteParaEnsaio[]> {
	const { rows } = await sql<{ id: string; name: string }>`
		select id, name from clients
		where anonymized_at is null
		order by name limit ${limite}
	`.execute(tx);
	return rows.map((r) => ({ id: r.id, nome: r.name }));
}

// ── a memória longa ───────────────────────────────────────────────────

export interface ConversaParaVetorizar {
	id: string;
	resumo: string;
}

/**
 * Conversas encerradas de uma cliente que ainda não têm vetor.
 *
 * Sem cliente, não há de quem lembrar — e conversa de número desconhecido não
 * vira memória de ninguém. Sem resumo, não há o que vetorizar: conversa de duas
 * mensagens é encerrada com o resumo escrito na hora, e se ele falhou, ela
 * simplesmente não entra.
 */
export async function conversasSemVetor(
	tx: TenantTx,
	limite = 20,
): Promise<ConversaParaVetorizar[]> {
	const { rows } = await sql<{ id: string; summary: string }>`
		select id, summary from conversations
		where origin = 'real' and closed_at is not null and summary_embedding is null
		  and client_id is not null and summary <> ''
		order by closed_at limit ${limite}
	`.execute(tx);
	return rows.map((r) => ({ id: r.id, resumo: r.summary }));
}

export async function gravarVetorDoResumo(
	tx: TenantTx,
	id: string,
	embedding: readonly number[],
): Promise<void> {
	const vetor = `[${embedding.join(",")}]`;
	await sql`
		update conversations set summary_embedding = ${vetor}::vector where id = ${id}
	`.execute(tx);
}

export interface LembrancaDoBanco {
	conversaId: string;
	quando: Date;
	texto: string;
	/** Quanto mais alto, mais parecido com a pergunta de agora. */
	score: number;
}

/**
 * O que esta cliente já conversou antes, por semelhança com a pergunta de agora.
 *
 * **Restrito ao `client_id`, e o `where` é a defesa.** Uma memória que cruzasse
 * clientes contaria a uma pessoa o que outra falou — o pior defeito possível
 * neste produto, e um que ninguém percebe até acontecer com alguém conhecido.
 *
 * Só conversa **encerrada**: a que está em curso é a de agora, e recuperá-la
 * seria mostrar ao modelo o que ele já tem na janela, com outra redação.
 */
export async function recuperarDaCliente(
	tx: TenantTx,
	clientId: string,
	embedding: readonly number[],
	opts: { excluir?: string | null; limite?: number; limiar?: number } = {},
): Promise<LembrancaDoBanco[]> {
	const vetor = `[${embedding.join(",")}]`;
	const excluir = opts.excluir ?? "00000000-0000-0000-0000-000000000000";

	/**
	 * O piso vai **na consulta**, não num `filter` depois.
	 *
	 * `order by ... limit 3` ordena, ele não julga: sem piso, a busca sempre
	 * devolvia três conversas, e "oi, tudo bem?" — que não se parece com nada —
	 * voltava com as três mais recentes. O agente então abria o papo recitando o
	 * que ela pediu meses atrás, sem ela ter perguntado.
	 */
	const piso = opts.limiar ?? LIMIAR_DA_LEMBRANCA;

	const { rows } = await sql<{ id: string; closed_at: Date; summary: string; score: number }>`
		select id, closed_at, summary,
		       1 - (summary_embedding <=> ${vetor}::vector) as score
		from conversations
		where client_id = ${clientId}
		  and closed_at is not null
		  and summary_embedding is not null
		  and id <> ${excluir}
		  and 1 - (summary_embedding <=> ${vetor}::vector) >= ${piso}
		order by summary_embedding <=> ${vetor}::vector
		limit ${opts.limite ?? 3}
	`.execute(tx);

	return rows.map((r) => ({
		conversaId: r.id,
		quando: new Date(r.closed_at),
		texto: r.summary,
		score: Number(r.score),
	}));
}

/** Exemplos aprovados que ainda não têm vetor. O worker os pega. */
export async function exemplosSemVetor(
	tx: TenantTx,
	limite = 50,
): Promise<Array<{ id: string; texto: string }>> {
	const { rows } = await sql<{ id: string; ask: string }>`
		select id, ask from style_examples
		where approved and embedding is null
		order by created_at limit ${limite}
	`.execute(tx);
	return rows.map((r) => ({ id: r.id, texto: r.ask }));
}

export async function gravarVetorDoExemplo(
	tx: TenantTx,
	id: string,
	embedding: readonly number[],
): Promise<void> {
	const vetor = `[${embedding.join(",")}]`;
	await sql`update style_examples set embedding = ${vetor}::vector where id = ${id}`.execute(tx);
}

/**
 * As vezes em que ela respondeu algo parecido com o que perguntaram agora.
 *
 * **O vetor é da pergunta**, não da resposta: o que se procura é uma situação
 * parecida, e é a pergunta que descreve a situação. Indexar a resposta acharia
 * exemplos que *soam* como a resposta que o modelo já ia dar — o que confirma o
 * que ele pensou em vez de ensinar.
 *
 * Os fixados ficam de fora: eles já estão no prompt, no pedaço estável, e
 * repeti-los aqui gastaria token para dizer a mesma coisa duas vezes.
 */
export async function recuperarExemplos(
	tx: TenantTx,
	agentId: string,
	embedding: readonly number[],
	limite = 3,
): Promise<Array<{ pergunta: string; resposta: string }>> {
	const vetor = `[${embedding.join(",")}]`;
	const { rows } = await sql<{ ask: string; reply: string }>`
		select ask, reply from style_examples
		where approved and not pinned and embedding is not null
		  and (agent_id is null or agent_id = ${agentId})
		  and 1 - (embedding <=> ${vetor}::vector) >= ${LIMIAR_DO_EXEMPLO}
		order by embedding <=> ${vetor}::vector
		limit ${limite}
	`.execute(tx);
	return rows.map((r) => ({ pergunta: r.ask, resposta: r.reply }));
}

/** Os exemplos aprovados, para destilar o guia. */
export async function exemplosParaGuia(
	tx: TenantTx,
	agentId: string,
	limite = 30,
): Promise<Array<{ pergunta: string; resposta: string }>> {
	const { rows } = await sql<{ ask: string; reply: string }>`
		select ask, reply from style_examples
		where approved and (agent_id is null or agent_id = ${agentId})
		order by pinned desc, created_at limit ${limite}
	`.execute(tx);
	return rows.map((r) => ({ pergunta: r.ask, resposta: r.reply }));
}
