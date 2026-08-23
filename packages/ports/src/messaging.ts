/**
 * O canal de mensagem.
 *
 * Dois adaptadores muito diferentes atrás da mesma porta: a API oficial da Meta
 * e o WhatsApp por QR. A porta é estreita porque a diferença entre eles é
 * enorme e **não pode vazar para o motor** — o motor decide o que dizer; o
 * canal decide como, e a que risco.
 *
 * Não existe `sendMany`. Envio em lote é exatamente o padrão que faz um número
 * ser banido, e uma porta que oferece o método convida a usá-lo.
 */

export type EspecieDeCanal = "whatsapp_cloud" | "whatsapp_qr";

/**
 * A classificação da Meta, e ela **muda o preço por mensagem**.
 *
 * `utility` é o que a cliente espera receber: confirmação, lembrete de horário,
 * aviso de algo que ela contratou. `marketing` é oferta. Classificar oferta
 * como utilitária é o caminho para a conta ser suspensa, e classificar
 * utilitária como oferta é pagar caro por engano.
 */
export type CategoriaDoTemplate = "utility" | "marketing" | "authentication";

export interface Template {
	nome: string;
	categoria: CategoriaDoTemplate;
	idioma: string;
	/** O corpo com `{{1}}`, `{{2}}`… como a Meta espera. */
	corpo: string;
	estado: "pending" | "approved" | "rejected";
	motivoDaRecusa: string | null;
}

export interface MensagemParaEnviar {
	/** Telefone em E.164. */
	para: string;
	corpo: string;
	/**
	 * Quando a conversa está fora da janela de 24h, a Meta exige template.
	 * Nulo = mensagem livre, só permitida dentro da janela.
	 */
	template: { nome: string; parametros: readonly string[] } | null;
	/** Nossa referência. Volta em todo webhook de entrega. */
	referencia: string;
}

export interface MensagemEnviada {
	referencia: string;
	/** O id do provedor. Nulo quando o canal não devolve um. */
	providerId: string | null;
	enviadaEm: Date;
}

/**
 * `destino` é o número **nosso** que recebeu o evento.
 *
 * Está em todo evento porque é como o webhook acha a clínica: um endpoint só
 * serve todas elas, e sem o destino o roteador teria que varrer schema por
 * schema procurando de quem é a mensagem — uma consulta por clínica a cada
 * entrega, e um jeito de contar quantas clínicas existem cronometrando a
 * resposta.
 */
export type EventoDeEntrega = { destino: string } & (
	| { tipo: "delivered"; referencia: string; quando: Date }
	| { tipo: "read"; referencia: string; quando: Date }
	| { tipo: "replied"; referencia: string; quando: Date; texto: string; de: string }
	| { tipo: "failed"; referencia: string; quando: Date; motivo: string }
);

export interface MessagingChannel {
	readonly especie: EspecieDeCanal;
	/**
	 * Envia **uma** mensagem.
	 *
	 * O ritmo é responsabilidade de quem chama, e o adaptador de QR recusa se
	 * o ritmo for rápido demais. Deixar o adaptador enfileirar esconderia o
	 * limite de quem precisa respeitá-lo.
	 */
	enviar(m: MensagemParaEnviar): Promise<MensagemEnviada>;
	lerWebhook(corpo: string, cabecalhos: Record<string, string>): EventoDeEntrega[] | null;
}

export type MotivoDeFalhaDeCanal =
	| "fora_da_janela"
	| "numero_invalido"
	| "template_nao_aprovado"
	| "canal_suspenso"
	| "ritmo_rapido_demais"
	| "provedor_indisponivel"
	| "banido";

export class ChannelError extends Error {
	constructor(
		readonly motivo: MotivoDeFalhaDeCanal,
		mensagem?: string,
		readonly temporario = false,
	) {
		super(mensagem ?? motivo);
		this.name = "ChannelError";
	}
}
