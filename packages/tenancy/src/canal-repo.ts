import { createHash } from "node:crypto";
import {
	CONFIRMACAO_DE_SAIDA,
	type EspecieDeOportunidade,
	type EstadoDoCanal,
	pediuParaSair,
} from "@pelevia/core";
import { sql } from "kysely";
import { dataCivil } from "./data-civil";
import type { TenantTx } from "./session";

/**
 * Os canais de mensagem contra o banco.
 *
 * Duas coisas aqui não são conveniência: o aceite de risco e a saída da
 * cliente. As duas têm um `check` ou um gatilho por baixo, e as funções abaixo
 * são só o caminho curto para fazer a coisa certa — se alguém escrever direto
 * na tabela, o banco continua recusando.
 */

export type EspecieDeCanal = "whatsapp_cloud" | "whatsapp_qr";
export type EstadoDeConexao = "disconnected" | "connecting" | "connected" | "suspended" | "banned";

export interface CanalNaTela {
	id: string;
	especie: EspecieDeCanal;
	telefone: string;
	estado: EstadoDeConexao;
	detalhe: string | null;
	diasDeVida: number | null;
	enviadasHoje: number;
	riscoAceitoEm: Date | null;
	versaoDoTextoAceito: number | null;
}

export function hashDoTexto(corpo: string): Buffer {
	return createHash("sha256").update(corpo, "utf8").digest();
}

// ── o texto de risco ──────────────────────────────────────────────────

export interface TextoDeRisco {
	versao: number;
	corpo: string;
	hash: Buffer;
}

/**
 * Publica uma versão do texto de risco.
 *
 * Nunca edita: a tabela é somente inserção por gatilho. Corrigir uma vírgula
 * exige publicar a versão seguinte, e é assim que o aceite de ontem continua
 * provando o que foi aceito ontem.
 */
export async function publicarTextoDeRisco(
	tx: TenantTx,
	versao: number,
	corpo: string,
): Promise<TextoDeRisco> {
	const hash = hashDoTexto(corpo);
	await sql`
		insert into risk_texts (version, body, hash)
		values (${versao}, ${corpo}, ${hash})
	`.execute(tx);
	return { versao, corpo, hash };
}

export async function lerTextoDeRiscoAtual(tx: TenantTx): Promise<TextoDeRisco | null> {
	const { rows } = await sql<{ version: number; body: string; hash: Buffer }>`
		select version, body, hash from risk_texts order by version desc limit 1
	`.execute(tx);
	const r = rows[0];
	return r ? { versao: r.version, corpo: r.body, hash: r.hash } : null;
}

// ── os canais ─────────────────────────────────────────────────────────

export async function lerCanais(tx: TenantTx): Promise<CanalNaTela[]> {
	const { rows } = await sql<{
		id: string;
		kind: EspecieDeCanal;
		phone_e164: string;
		status: EstadoDeConexao;
		status_detail: string | null;
		dias: string | null;
		enviadas: number;
		risk_ack_at: Date | null;
		risk_text_version: number | null;
	}>`
		select id, kind, phone_e164, status, status_detail,
		       case when live_since is null then null
		            else (current_date - live_since)::text end as dias,
		       case when sent_today_on = current_date then sent_today else 0 end as enviadas,
		       risk_ack_at, risk_text_version
		from channels
		order by kind, created_at
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		especie: r.kind,
		telefone: r.phone_e164,
		estado: r.status,
		detalhe: r.status_detail,
		diasDeVida: r.dias === null ? null : Number(r.dias),
		enviadasHoje: Number(r.enviadas),
		riscoAceitoEm: r.risk_ack_at ? new Date(r.risk_ack_at) : null,
		versaoDoTextoAceito: r.risk_text_version,
	}));
}

export async function conectarCanalOficial(
	tx: TenantTx,
	c: { telefone: string; providerId?: string | null; secretRef: string },
): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into channels (kind, phone_e164, provider_id, credentials, status, live_since)
		values ('whatsapp_cloud', ${c.telefone}, ${c.providerId ?? null},
		        ${JSON.stringify({ secret_ref: c.secretRef })}::jsonb,
		        'connecting', current_date)
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

export interface AceiteDeRisco {
	userId: string;
	/** De onde o aceite veio. É metade da prova. */
	ip: string;
}

/**
 * Cria o canal por QR **com** o aceite de risco, numa instrução só.
 *
 * Não existe função para criar sem aceite e aceitar depois. Ela abriria uma
 * janela — minutos, uma tela, um refresh — em que o canal existe sem a decisão
 * ter sido tomada, e é exatamente nessa janela que alguém aperta "conectar".
 */
export async function conectarCanalQr(
	tx: TenantTx,
	c: { telefone: string; aceite: AceiteDeRisco },
): Promise<{ id: string; versao: number }> {
	const texto = await lerTextoDeRiscoAtual(tx);
	if (!texto) throw new Error("Não há texto de risco publicado. Publique antes de conectar.");

	/**
	 * `live_since` nasce **nulo**, e é o que faz a rampa começar quando o número
	 * de fato conecta — não quando alguém preencheu o formulário. Cadastrar hoje
	 * e escanear o QR na semana que vem daria `diasDeVida = 7`, e o primeiro dia
	 * do número seria autorizado a mandar cento e cinquenta mensagens. É
	 * `marcarConectado` que carimba a data, uma vez só.
	 */
	const { rows } = await sql<{ id: string }>`
		insert into channels (
			kind, phone_e164, status,
			risk_ack_at, risk_ack_by, risk_ack_ip, risk_text_version, risk_text_hash
		)
		values (
			'whatsapp_qr', ${c.telefone}, 'connecting',
			now(), ${c.aceite.userId}, ${c.aceite.ip}::inet, ${texto.versao}, ${texto.hash}
		)
		returning id
	`.execute(tx);

	return { id: rows[0]?.id as string, versao: texto.versao };
}

/**
 * O estado que o adaptador usa para decidir se pode enviar.
 *
 * `enviadasHoje` zera pela data, não por um job: um contador que depende de
 * alguém rodar a meia-noite fica travado no dia seguinte a uma queda, e o
 * canal para de enviar sem ninguém entender por quê.
 */
export async function estadoDoCanal(tx: TenantTx, id: string): Promise<EstadoDoCanal | null> {
	const { rows } = await sql<{
		kind: EspecieDeCanal;
		dias: string | null;
		enviadas: number;
		status: EstadoDeConexao;
		risk_ack_at: Date | null;
	}>`
		select kind, status, risk_ack_at,
		       case when live_since is null then null
		            else (current_date - live_since)::text end as dias,
		       case when sent_today_on = current_date then sent_today else 0 end as enviadas
		from channels where id = ${id}
	`.execute(tx);

	const r = rows[0];
	if (!r) return null;

	return {
		especie: r.kind,
		diasDeVida: r.dias === null ? 0 : Number(r.dias),
		enviadasHoje: Number(r.enviadas),
		suspenso: r.status === "suspended" || r.status === "banned",
		riscoAceitoEm: r.risk_ack_at ? new Date(r.risk_ack_at) : null,
	};
}

/**
 * Soma uma mensagem no dia de hoje.
 *
 * `for update` porque duas mensagens saindo ao mesmo tempo lendo o mesmo
 * contador contariam uma — e a rampa existe justamente para não passar do
 * limite por engano.
 */
export async function contabilizarEnvio(tx: TenantTx, id: string): Promise<number> {
	await sql`select 1 from channels where id = ${id} for update`.execute(tx);
	const { rows } = await sql<{ sent_today: number }>`
		update channels
		set sent_today = case when sent_today_on = current_date then sent_today + 1 else 1 end,
		    sent_today_on = current_date
		where id = ${id}
		returning sent_today
	`.execute(tx);
	return Number(rows[0]?.sent_today ?? 0);
}

export async function suspenderCanal(
	tx: TenantTx,
	id: string,
	motivo: string,
	banimento: boolean,
): Promise<void> {
	await sql`
		update channels
		set status = ${banimento ? "banned" : "suspended"}, status_detail = ${motivo}
		where id = ${id}
	`.execute(tx);
}

// ── a saída da cliente ────────────────────────────────────────────────

export interface PedidoDeSaida {
	clientId: string;
	canal: string;
	telefone: string;
	/** O texto que a cliente mandou. É a prova do pedido. */
	corpo: string;
}

/**
 * Registra a saída e desliga a cliente, na mesma transação.
 *
 * As duas juntas ou nenhuma: registrar sem desligar deixa a pessoa recebendo
 * depois de ter pedido para sair, que é a reclamação; desligar sem registrar
 * deixa a clínica sem resposta quando a reclamação chega mesmo assim.
 *
 * `opted_out_at` só é escrito quando é nulo — a data do **primeiro** pedido é a
 * que vale. Reescrever a cada "PARE" repetido apagaria a prova mais antiga.
 */
export async function registrarSaida(tx: TenantTx, p: PedidoDeSaida): Promise<Date> {
	await sql`
		insert into optout_requests (client_id, channel, phone_e164, body)
		values (${p.clientId}, ${p.canal}, ${p.telefone}, ${p.corpo})
	`.execute(tx);

	const { rows } = await sql<{ opted_out_at: Date }>`
		update clients
		set opted_out_at = coalesce(opted_out_at, now())
		where id = ${p.clientId}
		returning opted_out_at
	`.execute(tx);

	return new Date(rows[0]?.opted_out_at as Date);
}

/**
 * Amarra a mensagem ao id do provedor, no momento do envio.
 *
 * Sem isso o webhook de entrega chega com um `wamid` que não corresponde a
 * linha nenhuma, e a entrega se perde em silêncio — que é o modo de falha mais
 * chato de diagnosticar num canal.
 */
export async function registrarEnvio(
	tx: TenantTx,
	messageId: string,
	providerId: string | null,
): Promise<void> {
	await sql`
		update messages set sent_at = coalesce(sent_at, now()), provider_id = ${providerId}
		where id = ${messageId}
	`.execute(tx);
}

export type EspecieDeEventoDeEntrega = "delivered" | "read" | "replied" | "failed";

/**
 * Marca entrega, leitura, resposta ou falha.
 *
 * `coalesce` em todas: a Meta reentrega, e a **primeira** hora é a verdadeira.
 * Sobrescrever faria "lida às 9h" virar "lida às 14h" numa reentrega da tarde.
 */
export async function registrarEvento(
	tx: TenantTx,
	e: { providerId: string; tipo: EspecieDeEventoDeEntrega; quando: Date; motivo?: string },
): Promise<boolean> {
	const coluna =
		e.tipo === "delivered"
			? sql`delivered_at = coalesce(delivered_at, ${e.quando})`
			: e.tipo === "read"
				? sql`read_at = coalesce(read_at, ${e.quando})`
				: e.tipo === "replied"
					? sql`replied_at = coalesce(replied_at, ${e.quando})`
					: sql`failed_at = coalesce(failed_at, ${e.quando}),
					      failure_reason = coalesce(failure_reason, ${e.motivo ?? null})`;

	const { rows } = await sql<{ id: string }>`
		update messages set ${coluna} where provider_id = ${e.providerId} returning id
	`.execute(tx);
	return rows.length > 0;
}

/**
 * O que fazer com uma mensagem que a cliente mandou.
 *
 * Uma função só, chamada pelos dois caminhos de entrada — o webhook da Meta e o
 * processo do QR. Duas cópias divergiriam, e a que divergisse seria a que deixa
 * alguém pedindo para sair e continuando a receber.
 *
 * Devolve o texto a enviar de volta, ou `null`. Quem envia é o canal; esta
 * função não conhece canal nenhum.
 */
export async function processarResposta(
	tx: TenantTx,
	r: { telefone: string; texto: string; canal: string },
): Promise<{ saiu: boolean; responder: string | null }> {
	if (!pediuParaSair(r.texto)) return { saiu: false, responder: null };

	const { rows } = await sql<{ id: string }>`
		select id from clients where phone_e164 = ${r.telefone} limit 1
	`.execute(tx);

	const clientId = rows[0]?.id;
	/**
	 * Número desconhecido também recebe a confirmação. Ele pode ser de alguém
	 * cadastrado com outro formato, ou de quem nunca foi cliente e recebeu por
	 * engano — os dois merecem a resposta, e nenhum dos dois deve receber
	 * silêncio depois de pedir para parar.
	 */
	if (!clientId) return { saiu: false, responder: CONFIRMACAO_DE_SAIDA };

	await registrarSaida(tx, {
		clientId,
		canal: r.canal,
		telefone: r.telefone,
		corpo: r.texto,
	});

	return { saiu: true, responder: CONFIRMACAO_DE_SAIDA };
}

export interface SaidaRegistrada {
	clientId: string;
	cliente: string;
	canal: string;
	corpo: string;
	quando: Date;
	desligadaEm: Date | null;
}

export async function lerSaidas(tx: TenantTx, limite = 100): Promise<SaidaRegistrada[]> {
	const { rows } = await sql<{
		client_id: string;
		cliente: string;
		channel: string;
		body: string;
		at: Date;
		opted_out_at: Date | null;
	}>`
		select r.client_id, c.name as cliente, r.channel, r.body, r.at, c.opted_out_at
		from optout_requests r
		join clients c on c.id = r.client_id
		order by r.at desc
		limit ${limite}
	`.execute(tx);

	return rows.map((r) => ({
		clientId: r.client_id,
		cliente: r.cliente,
		canal: r.channel,
		corpo: r.body,
		quando: new Date(r.at),
		desligadaEm: r.opted_out_at ? new Date(r.opted_out_at) : null,
	}));
}

/** Só para o relatório do dia: quantas saíram hoje, por canal. */
export async function saidasDoDia(tx: TenantTx, dia: Date): Promise<Record<string, number>> {
	const { rows } = await sql<{ channel: string; n: string }>`
		select channel, count(*) as n
		from optout_requests
		where at::date = ${dataCivil(dia)}::date
		group by channel
	`.execute(tx);

	const fora: Record<string, number> = {};
	for (const r of rows) fora[r.channel] = Number(r.n);
	return fora;
}

export interface MensagemNaFila {
	id: string;
	clientId: string;
	/** E.164. Mensagem sem número não sai, e a consulta já a deixa de fora. */
	telefone: string;
	corpo: string;
	especie: EspecieDeOportunidade;
	/**
	 * Horas desde a última mensagem **da cliente** para a clínica.
	 *
	 * É o que decide se precisa de template: fora da janela de 24h a Meta
	 * recusa texto livre. Nulo quando ela nunca escreveu.
	 */
	horasDesdeAResposta: number | null;
}

/**
 * O que está na fila e já pode sair.
 *
 * Três condições, e as três importam: enfileirada, ainda não enviada, e
 * **passou da hora de partida**. A terceira é a janela de desfazer — sem ela o
 * remetente pegaria a mensagem no mesmo segundo do clique, e o botão de
 * desfazer seria decoração.
 *
 * `order by send_after` porque a fila é uma fila: o que foi aprovado primeiro
 * sai primeiro, e no dia em que o limite diário cortar no meio, corta pelo fim.
 */
export async function mensagensParaEnviar(
	tx: TenantTx,
	agora: Date,
	limite: number,
): Promise<MensagemNaFila[]> {
	if (limite <= 0) return [];

	const { rows } = await sql<{
		id: string;
		client_id: string;
		phone_e164: string;
		body: string;
		kind: EspecieDeOportunidade;
		horas: string | null;
	}>`
		select m.id, m.client_id, c.phone_e164, m.body, o.kind,
		       extract(epoch from (${agora} - max(r.replied_at))) / 3600 as horas
		from messages m
		join clients c on c.id = m.client_id
		join opportunities o on o.id = m.opportunity_id
		left join messages r on r.client_id = m.client_id and r.replied_at is not null
		where m.queued_at is not null
		  and m.sent_at is null
		  and m.send_after <= ${agora}
		  and c.phone_e164 is not null
		  and c.opted_out_at is null
		group by m.id, c.phone_e164, o.kind, m.send_after
		order by m.send_after
		limit ${limite}
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		telefone: r.phone_e164,
		corpo: r.body,
		especie: r.kind,
		horasDesdeAResposta: r.horas === null ? null : Number(r.horas),
	}));
}

/**
 * Tira a mensagem da fila sem marcá-la como enviada.
 *
 * Para quando o canal recusa por algo que não vai melhorar sozinho — número
 * inválido, template não aprovado. Deixá-la na fila faria o remetente tentar
 * de novo a cada rodada, para sempre, contra o mesmo erro.
 */
export async function devolverAFila(
	tx: TenantTx,
	messageId: string,
	motivo: string,
): Promise<void> {
	await sql`
		update messages
		set queued_at = null, send_after = null,
		    failed_at = now(), failure_reason = ${motivo}
		where id = ${messageId}
	`.execute(tx);
}

/**
 * O canal conectado desta clínica, se houver. Um por clínica, hoje.
 *
 * A **espécie** vem junto porque ela decide qual processo drena a fila: o canal
 * oficial é HTTP e sem estado, e o remetente monta um a cada rodada; o de QR é
 * um socket vivo que mora em `tools/qr-worker`, e um segundo processo não
 * alcança esse socket. Sem a espécie aqui, o remetente tentaria mandar por um
 * canal que ele não tem como construir — e não mandaria nada, em silêncio.
 */
export async function canalConectado(
	tx: TenantTx,
): Promise<{ id: string; especie: EspecieDeCanal } | null> {
	const { rows } = await sql<{ id: string; kind: EspecieDeCanal }>`
		select id, kind from channels where status = 'connected' order by created_at limit 1
	`.execute(tx);
	const r = rows[0];
	return r ? { id: r.id, especie: r.kind } : null;
}

/**
 * O canal de um número, em qualquer estado.
 *
 * É como o `qr-worker` se acha: ele sobe com o telefone que vai atender, não
 * com o UUID da linha. Um processo iniciado por operador humano recebendo um
 * UUID por variável de ambiente é um erro de cópia esperando acontecer — e o
 * erro seria escrever o QR de um número no canal de outro.
 */
export async function canalPorNumero(
	tx: TenantTx,
	telefone: string,
): Promise<{ id: string; especie: EspecieDeCanal; estado: EstadoDeConexao } | null> {
	const { rows } = await sql<{ id: string; kind: EspecieDeCanal; status: EstadoDeConexao }>`
		select id, kind, status from channels where phone_e164 = ${telefone}
	`.execute(tx);
	const r = rows[0];
	return r ? { id: r.id, especie: r.kind, estado: r.status } : null;
}

// ── o pareamento por QR ───────────────────────────────────────────────

export interface Pareamento {
	estado: EstadoDeConexao;
	detalhe: string | null;
	/** O código a desenhar. Nulo quando não há um válido agora. */
	codigo: string | null;
}

/**
 * Guarda o código que a dona da clínica precisa escanear.
 *
 * O código é secreto — quem o lê entra na conta de WhatsApp da clínica — e vive
 * segundos: a biblioteca gera outro assim que este expira. Guardar a validade
 * junto é o que impede a tela de mostrar um código morto, que é a versão do bug
 * em que a pessoa aponta o celular para a tela e nada acontece.
 */
export async function guardarPareamento(
	tx: TenantTx,
	id: string,
	codigo: string,
	expiraEm: Date,
): Promise<void> {
	await sql`
		update channels
		set pairing_code = ${codigo}, pairing_expires_at = ${expiraEm},
		    status = 'connecting', status_detail = null
		where id = ${id}
	`.execute(tx);
}

/**
 * O que a tela precisa saber para desenhar (ou parar de desenhar) o QR.
 *
 * A expiração é conferida **no banco**, com o relógio do banco. Comparar no
 * Node usaria o relógio de outra máquina, e a diferença entre os dois já custou
 * um dia inteiro de depuração neste projeto.
 */
export async function lerPareamento(tx: TenantTx, id: string): Promise<Pareamento | null> {
	const { rows } = await sql<{
		status: EstadoDeConexao;
		status_detail: string | null;
		pairing_code: string | null;
	}>`
		select status, status_detail,
		       case when pairing_expires_at > now() then pairing_code else null end as pairing_code
		from channels where id = ${id}
	`.execute(tx);
	const r = rows[0];
	return r ? { estado: r.status, detalhe: r.status_detail, codigo: r.pairing_code } : null;
}

/**
 * O socket abriu: o canal está de pé.
 *
 * Apaga o código de pareamento — ele já foi usado, e um segredo usado guardado
 * é só um segredo vazando — e carimba `live_since` **uma vez**. O `coalesce` é
 * o assunto da linha: reconectar depois de uma queda não pode zerar a rampa,
 * senão um número com trinta dias de vida volta a ser um número novo toda vez
 * que a internet da clínica oscila, e o teto do dia despenca de duzentos e
 * cinquenta para dez.
 */
export async function marcarConectado(tx: TenantTx, id: string): Promise<void> {
	await sql`
		update channels
		set status = 'connected', status_detail = null,
		    pairing_code = null, pairing_expires_at = null,
		    live_since = coalesce(live_since, current_date)
		where id = ${id}
	`.execute(tx);
}
