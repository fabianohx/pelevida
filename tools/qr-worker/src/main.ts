import { whatsappQr } from "@pelevia/adapters";
import type { EstadoDoCanal } from "@pelevia/core";
import { drenarFila } from "@pelevia/envio";
import type { EventoDeEntrega, MessagingChannel } from "@pelevia/ports";
import {
	canalPorNumero,
	estadoDoCanal,
	guardarPareamento,
	marcarConectado,
	processarResposta,
	suspenderCanal,
	withTenant,
} from "@pelevia/tenancy";
import { abrirSocket, type SocketVivo } from "./socket";

/**
 * O processo do WhatsApp por QR.
 *
 * Roda **sozinho**, e é o ponto inteiro deste diretório. A biblioteca que fala
 * o protocolo do WhatsApp é não oficial: ela reimplementa um protocolo fechado
 * que muda sem aviso, e mais cedo ou mais tarde ela derruba o processo dela.
 * Dentro do app, isso derrubaria a agenda, o caixa e o prontuário junto — por
 * uma biblioteca que existe para economizar a conta de mensagem.
 *
 * Por isso: processo separado, e uma regra de CI que recusa o import do
 * adaptador de QR dentro de `apps/`.
 *
 * ## Ele também drena a fila
 *
 * E é obrigado a drenar. O `tools/remetente` lê a fila no processo dele e não
 * alcança este socket; enquanto ninguém drenasse daqui, a fila de uma clínica
 * de QR ficaria cheia para sempre. O laço é o mesmo dos dois lados
 * (`@pelevia/envio`) — o que muda é só qual canal cada processo sabe construir.
 *
 * ## Como subir
 *
 *     set -a; . ./.env.dev; set +a
 *     TENANT_ID=... QR_PHONE_E164=+5562999990000 \
 *       pnpm --filter @pelevia/qr-worker start
 *
 * O canal já tem que estar cadastrado em `/secretaria-virtual/whatsapp`, **com o
 * aceite de risco** —
 * o banco recusa a linha sem ele. O QR aparece nessa mesma tela.
 *
 * `PELEVIA_ENVIO_REAL=sim` continua valendo: sem ele o processo conecta, mostra
 * o QR e escreve no log o que mandaria, sem mandar. A base de desenvolvimento
 * tem mil trezentos e setenta e oito telefones de pessoas de verdade.
 *
 * O supervisor (systemd, Docker, o que for) reinicia quando ele cai. Cair é
 * esperado; levar o app junto é que não pode.
 */

const tenantId = exigir("TENANT_ID");
const numero = exigir("QR_PHONE_E164");

/** Onde a sessão fica em disco. Quem tem esta pasta tem a conta de WhatsApp. */
const PASTA = process.env.QR_SESSAO_DIR ?? `.qr-sessao/${numero.replace(/\D/g, "")}`;

const INTERVALO_MS = Number(process.env.REMETENTE_INTERVALO_MS ?? 15_000);
const LOTE = Number(process.env.REMETENTE_LOTE ?? 20);
const ENVIO_REAL = process.env.PELEVIA_ENVIO_REAL === "sim";

function registrar(linha: string): void {
	console.log(`[qr] ${linha}`);
}

async function principal(): Promise<void> {
	const canalNoBanco = await withTenant(tenantId, (tx) => canalPorNumero(tx, numero));
	if (canalNoBanco === null) {
		throw new Error(
			`Não há canal cadastrado para ${numero}. Cadastre em /secretaria-virtual/whatsapp primeiro.`,
		);
	}
	if (canalNoBanco.especie !== "whatsapp_qr") {
		throw new Error(`O canal de ${numero} é oficial, não por QR. Quem o atende é o remetente.`);
	}
	const channelId = canalNoBanco.id;

	registrar(
		ENVIO_REAL
			? "ENVIO REAL LIGADO — mensagens vão sair para telefones de verdade"
			: "ensaio: nada sai. Ligue com PELEVIA_ENVIO_REAL=sim",
	);

	/**
	 * O estado do canal, relido a cada rodada.
	 *
	 * O adaptador pede o estado de forma síncrona — ele consulta a rampa dentro
	 * de `enviar`, e não dá para abrir uma transação ali. Então o valor é
	 * atualizado logo antes de cada drenagem, que é o único momento em que ele
	 * muda de forma que importe.
	 */
	let estado: EstadoDoCanal = {
		especie: "whatsapp_qr",
		diasDeVida: 0,
		enviadasHoje: 0,
		/** Começa suspenso: nada sai antes da primeira leitura do banco. */
		suspenso: true,
		riscoAceitoEm: null,
	};

	let socket: SocketVivo | null = null;
	let parado = false;
	/**
	 * O socket está de pé agora?
	 *
	 * Sem isto o laço drenaria a fila com o socket caído: cada mensagem viraria
	 * um erro temporário, voltaria para a fila e escreveria uma linha no log —
	 * vinte linhas a cada quinze segundos, enquanto a internet da clínica estiver
	 * fora. O trabalho não é perdido; só não faz sentido tentar.
	 */
	let conectado = false;

	socket = await abrirSocket({
		numero,
		pasta: PASTA,
		registrar,
		aoGerarQr: (codigo, expiraEm) => {
			/**
			 * O QR vai para o banco porque a tela está em outro processo. Ele vive
			 * vinte segundos e é apagado assim que a conexão abre — quem o lê entra
			 * na conta de WhatsApp da clínica.
			 */
			withTenant(tenantId, (tx) => guardarPareamento(tx, channelId, codigo, expiraEm))
				.then(() =>
					registrar("QR novo publicado. Abra /secretaria-virtual/whatsapp para escanear."),
				)
				.catch((e) => console.error("[qr] não consegui publicar o QR:", e));
		},
		aoAbrir: () => {
			conectado = true;
			withTenant(tenantId, (tx) => marcarConectado(tx, channelId))
				.then(() => registrar(`conectado em ${numero}`))
				.catch((e) => console.error("[qr] não consegui marcar como conectado:", e));
		},
		aoFechar: () => {
			conectado = false;
		},
	});

	const canal = whatsappQr({
		socket,
		numero,
		estado: () => estado,
		aoSuspender: (m) => {
			/**
			 * Banimento suspende no banco, não só na memória deste processo. Se
			 * ficasse só aqui, um restart do supervisor voltaria a tentar enviar
			 * pelo número banido — que é o que transforma uma suspeita em
			 * confirmação.
			 */
			parado = true;
			estado = { ...estado, suspenso: true };
			if (m.paraNos) console.error(`[qr] ${m.paraNos}`);
			registrar(m.paraAClinica);

			withTenant(tenantId, (tx) => suspenderCanal(tx, channelId, m.paraAClinica, m.banimento))
				.catch((e) => console.error("[qr] não consegui suspender o canal:", e))
				.finally(() => {
					/**
					 * Fecha o socket **sem** deslogar. `logout` desconectaria o
					 * aparelho no celular da clínica; o problema aqui é nosso, e um
					 * problema nosso não pode custar a ela um QR novo.
					 */
					void socket?.encerrar();
				});
		},
		aoReceber: (e) => {
			/**
			 * Não dá para `await` aqui: o socket chama de forma síncrona. O `catch`
			 * é obrigatório — uma promessa rejeitada sem tratamento derruba o
			 * processo no Node, e derrubar por causa de um "PARE" seria irônico.
			 */
			tratarRecebida(canal, e).catch((erro) => console.error("[qr] recebida:", erro));
		},
	});

	async function umaRodada(): Promise<void> {
		try {
			const atual = await withTenant(tenantId, (tx) => estadoDoCanal(tx, channelId));
			if (atual !== null) estado = atual;

			/** Socket caído é espera, não falha: a fila continua lá para a próxima. */
			if (!conectado) return;

			const r = await drenarFila({
				tenantId,
				canalId: channelId,
				canal: ENVIO_REAL ? canal : null,
				lote: LOTE,
				registrar,
			});
			if (r.enviadas + r.ensaiadas + r.recusadas > 0) {
				registrar(`${r.enviadas} enviadas, ${r.ensaiadas} em ensaio, ${r.recusadas} recusadas`);
			}
		} catch (e) {
			console.error("[qr] rodada falhou:", e instanceof Error ? e.message : e);
		}
	}

	for (;;) {
		if (parado) {
			registrar("canal suspenso. Encerrando.");
			return;
		}
		await umaRodada();
		await new Promise((r) => setTimeout(r, INTERVALO_MS));
	}
}

/**
 * O que fazer com uma mensagem que chegou.
 *
 * A decisão é de `processarResposta`, a mesma função que o webhook da Meta
 * chama. Uma cópia aqui divergiria, e a que divergisse seria a que deixa
 * alguém pedindo para sair e continuando a receber.
 */
async function tratarRecebida(canal: MessagingChannel, e: EventoDeEntrega): Promise<void> {
	if (e.tipo !== "replied") return;

	const responder = await withTenant(tenantId, async (tx) => {
		const r = await processarResposta(tx, {
			telefone: e.de,
			texto: e.texto,
			canal: "whatsapp_qr",
		});
		return r.responder;
	});

	if (!responder) return;

	/**
	 * A confirmação sai **fora** da transação, e a falha dela não desfaz a
	 * saída: o desligamento já está gravado. A confirmação é cortesia; o
	 * desligamento é a obrigação.
	 */
	await canal
		.enviar({ para: e.de, corpo: responder, template: null, referencia: `saida:${e.de}` })
		.catch((erro) => console.error("[qr] confirmação de saída:", erro));
}

function exigir(nome: string): string {
	const v = process.env[nome];
	if (!v) throw new Error(`${nome} não definida.`);
	return v;
}

principal().catch((e) => {
	console.error("[qr] caiu:", e);
	/**
	 * Sai com erro para o supervisor reiniciar. Ficar de pé sem socket seria
	 * pior: as mensagens entrariam na fila e ninguém as mandaria.
	 */
	process.exit(1);
});
