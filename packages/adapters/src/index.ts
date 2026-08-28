export { anthropicLlm, type OpcoesDoAdaptador, type PrecoPorMilhao } from "./anthropic/llm";
export { asaas, type OpcoesDoAsaas } from "./asaas";
export { pedidoDaComposicao, SYSTEM_DA_COMPOSICAO } from "./composicao";
export {
	DocumentoIlegivelError,
	extrairTexto,
	RECUSADOS,
	TIPOS_ACEITOS,
	type TipoDeDocumento,
	tipoDe,
} from "./documento";
export { buscadorDoAcervo, type OpcoesDoBuscadorDeAcervo } from "./documento/buscador";
export {
	EmbedderIndisponivelError,
	embedder,
	type OpcoesDoEmbedder,
	type TransporteDeEmbedding,
} from "./embedder";
export { EmbedderNaoConfiguradoError, embedderPadrao, vetorDe } from "./embedder/padrao";
export {
	type ConversaDoPacote,
	conversasDoZip,
	MAX_BYTES_POR_CONVERSA,
} from "./exportacao/whatsapp";
export { discoLocal, type OpcoesDoDisco } from "./filesystem-store";
export { focusNfe, type OpcoesDoFocus } from "./focus-nfe";
export { googleCalendar, type OpcoesDoGoogle, type Transporte } from "./google-calendar";
export { llmDoMotor, type MotorParaProvider, MotorSemAdaptadorError } from "./motor";
export {
	nomeDeOpenAI,
	nomeParaOpenAI,
	type OpcoesDoChat,
	openaiLlm,
	type TransporteDeChat,
} from "./openai/llm";
export { systemClock } from "./system-clock";
export {
	buscadorWeb,
	LinkRecusadoError,
	type OpcoesDoBuscador,
	textoDoHtml,
} from "./web-fetch";
export { type OpcoesDoCloud, whatsappCloud } from "./whatsapp-cloud";
export { type OpcoesDoQr, type SocketDoQr, whatsappQr } from "./whatsapp-qr";
