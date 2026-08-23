/**
 * NFS-e: nota fiscal de serviço.
 *
 * A porta é assíncrona **por natureza**, não por conveniência: quem emite é a
 * prefeitura, e prefeitura de cidade brasileira sai do ar. `emitir` entrega o
 * pedido e devolve; o resultado chega por consulta ou por webhook.
 */

export interface PedidoDeNota {
	/** Nossa referência. Volta em toda resposta e em todo webhook. */
	referencia: string;
	tomador: {
		nome: string;
		cpfCnpj: string | null;
		email: string | null;
	};
	valorCents: number;
	descricao: string;
	/** Código do serviço na lista da LC 116, como a prefeitura espera. */
	itemListaServico: string;
}

export type SituacaoDaNota = "processando" | "autorizada" | "recusada" | "cancelada";

export interface NotaEmitida {
	referencia: string;
	situacao: SituacaoDaNota;
	providerId: string | null;
	numero: string | null;
	codigoVerificacao: string | null;
	url: string | null;
	xml: string | null;
	/** A frase da prefeitura, quando recusa. Serve para a tela. */
	motivo: string | null;
}

export interface NfseProvider {
	readonly provider: string;
	/**
	 * Entrega o pedido. Não espera a prefeitura.
	 *
	 * A referência é nossa e vai junto: sem ela, uma resposta perdida deixa uma
	 * nota emitida que ninguém consegue reencontrar — e emitir de novo é
	 * duplicar documento fiscal.
	 */
	emitir(p: PedidoDeNota): Promise<NotaEmitida>;
	consultar(referencia: string): Promise<NotaEmitida | null>;
	cancelar(referencia: string, justificativa: string): Promise<void>;
	lerWebhook(corpo: string, cabecalhos: Record<string, string>): NotaEmitida | null;
}

export type MotivoDeFalhaDeNota =
	| "prefeitura_indisponivel"
	| "dados_invalidos"
	| "configuracao_invalida"
	| "municipio_nao_atendido";

export class NfseError extends Error {
	constructor(
		readonly motivo: MotivoDeFalhaDeNota,
		mensagem?: string,
		/** Se vale tentar de novo. Recusa por dado errado não melhora sozinha. */
		readonly temporario = false,
	) {
		super(mensagem ?? motivo);
		this.name = "NfseError";
	}
}
