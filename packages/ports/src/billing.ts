/**
 * Cobrança recorrente.
 *
 * O gateway cuida da recorrência, das tentativas e da régua de cobrança. Não
 * se constrói máquina de estado de billing aqui: a única coisa que este lado
 * guarda é o que aconteceu, e mesmo isso vem do webhook.
 *
 * A porta é estreita de propósito. Não há `chargeNow` nem `refund`: cobrar
 * fora do ciclo e estornar são decisões de dinheiro, e dinheiro não tem
 * caminho automático neste sistema (regra 6).
 */

export interface AssinaturaParaCriar {
	/** Identificador da cliente no gateway. Criado antes, uma vez. */
	customerId: string;
	valorCents: number;
	/** Dia do mês da cobrança. */
	diaDoVencimento: number;
	descricao: string;
	/** Referência nossa, devolvida em todo webhook. */
	referenciaExterna: string;
}

export interface AssinaturaCriada {
	subscriptionId: string;
	proximaCobranca: Date;
}

export type TipoDeEventoDeCobranca =
	| "cobranca_confirmada"
	| "cobranca_falhou"
	| "assinatura_cancelada";

export interface EventoDeCobranca {
	/** Id do evento no gateway. É a chave de idempotência. */
	eventId: string;
	tipo: TipoDeEventoDeCobranca;
	subscriptionId: string;
	valorCents: number;
	quando: Date;
	/** Motivo legível, quando a cobrança falha. */
	motivo: string | null;
	bruto: unknown;
}

export interface BillingProvider {
	readonly provider: string;
	criarCliente(dados: { nome: string; cpf: string | null; email: string | null }): Promise<string>;
	criarAssinatura(a: AssinaturaParaCriar): Promise<AssinaturaCriada>;
	cancelarAssinatura(subscriptionId: string): Promise<void>;
	/**
	 * Confere a assinatura do webhook e traduz o corpo.
	 *
	 * Devolve `null` quando a assinatura não bate — o handler descarta sem
	 * consultar tenant nenhum. Corpo não verificado que vira consulta é um
	 * oráculo de existência de clínica para quem souber o formato.
	 */
	lerWebhook(corpo: string, cabecalhos: Record<string, string>): EventoDeCobranca | null;
}

export type MotivoDeFalhaDeCobranca =
	| "cliente_recusado"
	| "assinatura_nao_encontrada"
	| "gateway_indisponivel"
	| "configuracao_invalida";

export class BillingError extends Error {
	constructor(
		readonly motivo: MotivoDeFalhaDeCobranca,
		mensagem?: string,
	) {
		super(mensagem ?? motivo);
		this.name = "BillingError";
	}
}
