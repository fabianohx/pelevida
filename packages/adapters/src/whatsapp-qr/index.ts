import {
	type Desconexao,
	type EstadoDoCanal,
	intervaloEntreEnvios,
	lerDesconexao,
	podeEnviar,
} from "@pelevia/core";
import type {
	EventoDeEntrega,
	MensagemEnviada,
	MensagemParaEnviar,
	MessagingChannel,
} from "@pelevia/ports";
import { ChannelError } from "@pelevia/ports";

/**
 * WhatsApp por QR, não oficial.
 *
 * O canal barato e arriscado. **Número banido pelo WhatsApp não volta**, e é
 * por isso que este adaptador tem rampa, intervalo sorteado e detecção de
 * banimento — coisas que o canal oficial não precisa.
 *
 * O socket é injetado. Na produção é o Baileys, rodando **em processo
 * separado**: uma biblioteca não oficial que reimplementa um protocolo fechado
 * derruba o processo dela mais cedo ou mais tarde, e não pode levar o app junto.
 * Aqui, a injeção é o que permite testar tudo isso sem rede.
 */

export interface SocketDoQr {
	enviarTexto(para: string, corpo: string): Promise<{ id: string }>;
	/** Registra o observador de desconexão. */
	aoDesconectar(fn: (d: { codigo: number | null; mensagem: string }) => void): void;
	/** Registra o observador de mensagem recebida. */
	aoReceber(fn: (m: { de: string; texto: string; quando: Date }) => void): void;
}

export interface Relogio {
	agora(): Date;
	esperar(ms: number): Promise<void>;
}

export interface OpcoesDoQr {
	socket: SocketDoQr;
	/** O número deste canal, em E.164. Vai como `destino` em todo evento. */
	numero: string;
	/** Lê o estado atual do canal: dias de vida, enviadas hoje, aceite de risco. */
	estado: () => EstadoDoCanal;
	/** Chamado quando o canal deve ser suspenso. Quem persiste é o repositório. */
	aoSuspender: (motivo: {
		banimento: boolean;
		paraAClinica: string;
		paraNos: string | null;
	}) => void;
	/**
	 * Mensagem recebida.
	 *
	 * O canal por QR não tem webhook: o socket empurra. O evento sai no mesmo
	 * formato do canal oficial de propósito — quem trata "PARE" é a mesma função
	 * nos dois caminhos, e dois formatos dariam dois tratamentos.
	 */
	aoReceber?: (e: EventoDeEntrega) => void;
	relogio?: Relogio;
	/** O sorteio do intervalo. Injetado para o teste poder fixá-lo. */
	sorteio?: () => number;
}

const RELOGIO_REAL: Relogio = {
	agora: () => new Date(),
	esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export function whatsappQr(opts: OpcoesDoQr): MessagingChannel {
	const relogio = opts.relogio ?? RELOGIO_REAL;
	const sorteio = opts.sorteio ?? Math.random;

	let ultimoEnvio: number | null = null;
	let desconexoesSeguidas = 0;

	opts.socket.aoReceber((m) => {
		opts.aoReceber?.({
			destino: opts.numero,
			tipo: "replied",
			/** Sem contexto de mensagem original: o telefone é a única âncora. */
			referencia: m.de,
			quando: m.quando,
			texto: m.texto,
			de: m.de,
		});
	});

	opts.socket.aoDesconectar((d) => {
		desconexoesSeguidas += 1;
		const leitura = lerDesconexao({ ...d, seguidas: desconexoesSeguidas } as Desconexao);

		if (leitura.banimento) {
			/**
			 * Banimento suspende **e avisa os dois lados**. A clínica precisa
			 * decidir hoje o que fazer com o número; nós precisamos saber que
			 * aconteceu, porque banimento em série é sinal de que a rampa está
			 * errada.
			 */
			opts.aoSuspender({
				banimento: true,
				paraAClinica: leitura.mensagemParaAClinica,
				paraNos: leitura.mensagemParaNos,
			});
			return;
		}
		if (!leitura.reconectar) {
			opts.aoSuspender({
				banimento: false,
				paraAClinica: leitura.mensagemParaAClinica,
				paraNos: null,
			});
		}
	});

	return {
		especie: "whatsapp_qr",

		async enviar(m: MensagemParaEnviar): Promise<MensagemEnviada> {
			const estado = opts.estado();

			/**
			 * A rampa e o aceite de risco são conferidos **aqui**, antes do socket.
			 * Deixar para o socket faria a mensagem sair e só então o limite ser
			 * notado — e no WhatsApp não existe desfazer.
			 */
			const pode = podeEnviar(estado);
			if (!pode.pode) {
				const motivo =
					pode.motivo === "sem_aceite_de_risco"
						? "canal_suspenso"
						: pode.motivo === "suspenso"
							? "canal_suspenso"
							: "ritmo_rapido_demais";
				throw new ChannelError(motivo, pode.mensagem, motivo === "ritmo_rapido_demais");
			}

			/**
			 * O intervalo é respeitado **dormindo**, não recusando. Recusar
			 * empurraria o problema para quem chama, e quem chama resolveria com um
			 * laço apertado — que é exatamente o padrão que queima o número.
			 */
			if (ultimoEnvio !== null) {
				const alvo = intervaloEntreEnvios(sorteio());
				const passou = relogio.agora().getTime() - ultimoEnvio;
				if (passou < alvo) await relogio.esperar(alvo - passou);
			}

			try {
				const r = await opts.socket.enviarTexto(m.para, m.corpo);
				ultimoEnvio = relogio.agora().getTime();
				/** Envio que passa zera a contagem: a sessão está viva. */
				desconexoesSeguidas = 0;
				return { referencia: m.referencia, providerId: r.id, enviadaEm: relogio.agora() };
			} catch (e) {
				/**
				 * `ChannelError` vindo do socket passa direto.
				 *
				 * O socket sabe coisas que este adaptador não tem como adivinhar
				 * pela mensagem de erro, e a principal é número que não tem
				 * WhatsApp. Reembalar tudo como "provedor indisponível" — que é
				 * temporário — faria a fila tentar para sempre contra um número que
				 * nunca vai receber.
				 *
				 * Banimento anunciado pelo socket ainda suspende: a decisão de
				 * suspender é daqui, e deixá-la para quem lançou o erro daria dois
				 * lugares que decidem a mesma coisa.
				 */
				if (e instanceof ChannelError) {
					if (e.motivo === "banido") {
						opts.aoSuspender({ banimento: true, paraAClinica: e.message, paraNos: e.message });
					}
					throw e;
				}

				const mensagem = e instanceof Error ? e.message : String(e);
				const leitura = lerDesconexao({ codigo: null, mensagem, seguidas: desconexoesSeguidas });
				if (leitura.banimento) {
					opts.aoSuspender({
						banimento: true,
						paraAClinica: leitura.mensagemParaAClinica,
						paraNos: leitura.mensagemParaNos,
					});
					throw new ChannelError("banido", leitura.mensagemParaAClinica);
				}
				throw new ChannelError("provedor_indisponivel", "O canal falhou no envio.", true);
			}
		},

		/**
		 * O canal por QR não recebe webhook: o socket empurra os eventos.
		 *
		 * Devolver `null` aqui é a resposta honesta — e é o que impede alguém de
		 * apontar o endpoint da Meta para este adaptador achando que funciona.
		 */
		lerWebhook(): EventoDeEntrega[] | null {
			return null;
		},
	};
}
