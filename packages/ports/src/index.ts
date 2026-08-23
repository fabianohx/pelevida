/**
 * Os ports que o core consome. Uma interface só existe aqui quando há uma
 * segunda implementação real ou risco de fornecedor.
 *
 * MessagingChannel · PaymentGateway · FiscalDocument · ObjectStorage chegam
 * nas suas próprias tasks.
 */

/**
 * O motor inteiro é aritmética de data. Testar "97 dias desde a toxina"
 * exige controlar o agora — por isso Clock é port, não `new Date()` solto.
 */
export interface Clock {
	now(): Date;
	readonly timeZone: string;
}

export {
	type AssinaturaCriada,
	type AssinaturaParaCriar,
	BillingError,
	type BillingProvider,
	type EventoDeCobranca,
	type MotivoDeFalhaDeCobranca,
	type TipoDeEventoDeCobranca,
} from "./billing";
export {
	type BlocoExterno,
	CalendarError,
	type CalendarLink,
	type CalendarProvider,
	ESCOPO_GOOGLE,
	type EspelhoDeAtendimento,
	type MotivoDeFalhaDeCalendario,
} from "./calendar";
export {
	assertDimensoes,
	DIMENSOES_DO_EMBEDDING,
	DimensaoInesperadaError,
	type Embedder,
} from "./embedder";
export {
	type AgentRunInput,
	type AgentRunResult,
	type ChamadaDeFerramenta,
	type ComposeInput,
	type ComposeResult,
	type LlmProvider,
	type MensagemDeTurno,
	type MotivoDeParada,
	type ToolSpec,
	USO_ZERO,
	type UsoDoModelo,
} from "./llm";
export {
	type CategoriaDoTemplate,
	ChannelError,
	type EspecieDeCanal,
	type EventoDeEntrega,
	type MensagemEnviada,
	type MensagemParaEnviar,
	type MessagingChannel,
	type MotivoDeFalhaDeCanal,
	type Template,
} from "./messaging";
export {
	type MotivoDeFalhaDeNota,
	NfseError,
	type NfseProvider,
	type NotaEmitida,
	type PedidoDeNota,
	type SituacaoDaNota,
} from "./nfse";
export {
	type MotivoDeFalhaDeArmazenamento,
	type ObjectStore,
	type ObjetoGravado,
	StorageError,
} from "./storage";
