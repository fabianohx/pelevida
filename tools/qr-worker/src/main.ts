import { whatsappQr } from "@pelevia/adapters";
import type { EventoDeEntrega } from "@pelevia/ports";
import { processarResposta, suspenderCanal, withTenant } from "@pelevia/tenancy";
import { abrirSocket } from "./socket";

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
 * Como subir:
 *
 *     pnpm --filter @pelevia/qr-worker start
 *
 * O supervisor (systemd, Docker, o que for) reinicia quando ele cai. Cair é
 * esperado; levar o app junto é que não pode.
 */

const tenantId = exigir("TENANT_ID");
const numero = exigir("QR_PHONE_E164");
const channelId = exigir("QR_CHANNEL_ID");

async function principal(): Promise<void> {
	const socket = await abrirSocket({ numero });

	const canal = whatsappQr({
		socket,
		numero,
		estado: () => estadoEmMemoria,
		aoSuspender: async (m) => {
			/**
			 * Banimento suspende no banco, não só na memória deste processo. Se
			 * ficasse só aqui, um restart do supervisor voltaria a tentar enviar
			 * pelo número banido — que é o que transforma uma suspeita em
			 * confirmação.
			 */
			await withTenant(tenantId, (tx) =>
				suspenderCanal(tx, channelId, m.paraAClinica, m.banimento),
			);
			estadoEmMemoria = { ...estadoEmMemoria, suspenso: true };
			if (m.paraNos) console.error(`[qr] ${m.paraNos}`);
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

	console.log(`[qr] conectado em ${numero}`);
}

/**
 * O que fazer com uma mensagem que chegou.
 *
 * A decisão é de `processarResposta`, a mesma função que o webhook da Meta
 * chama. Uma cópia aqui divergiria, e a que divergisse seria a que deixa
 * alguém pedindo para sair e continuando a receber.
 */
async function tratarRecebida(
	canal: { enviar: (m: Parametros) => Promise<unknown> },
	e: EventoDeEntrega,
): Promise<void> {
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

interface Parametros {
	para: string;
	corpo: string;
	template: null;
	referencia: string;
}

/**
 * O estado do canal, em memória e recarregado a cada envio.
 *
 * Provisório e assumido: este processo cuida de **um** canal, e a rampa exata
 * vem do banco no envio (`estadoDoCanal`). Aqui fica só o que muda por evento
 * do socket.
 */
let estadoEmMemoria = {
	especie: "whatsapp_qr" as const,
	diasDeVida: Number(process.env.QR_DIAS_DE_VIDA ?? 0),
	enviadasHoje: 0,
	suspenso: false,
	riscoAceitoEm: new Date(exigir("QR_RISCO_ACEITO_EM")),
};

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
