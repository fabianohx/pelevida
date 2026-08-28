/**
 * A parte do domínio que pode ir para o navegador.
 *
 * O barril `@pelevia/core` puxa `node:crypto` — hash de senha, cofre de
 * credencial, hash de prontuário. Um componente cliente que importe dele
 * quebra o build, e quebrar o build é a versão boa do problema: a versão ruim
 * seria empacotar código de servidor num arquivo que vai para o navegador.
 *
 * Esta entrada existe para que a tela use as **mesmas** funções do servidor.
 * A alternativa — reescrever a conta em TypeScript de cliente — dá duas contas
 * de dinheiro, uma na tela e outra no banco, e a divergência aparece na frente
 * da cliente depois de ela já ter ouvido o total.
 *
 * A regra é conferida por `tools/ci/check-cliente.py`: arquivo com
 * `"use client"` importa daqui, nunca do barril.
 */

export { dia, FUSO_PADRAO, hora, instanteLocal, noFuso } from "./agenda/booking";
export {
	agruparPorPeriodo,
	type LinhaDaAgenda,
	type LinhaDeAtendimento,
	type LinhaDeBloqueio,
	type LinhaDeVaga,
	resumirDia,
	situacaoNaTela,
} from "./agenda/dia";
export {
	fraseDaTaxa,
	MINIMO_PARA_CONFIAR,
	type TaxaDeFuro,
	taxaConfiavel,
	taxaDeFuro,
} from "./agenda/noshow";
export {
	type EspecieDeRegra,
	MAX_CHARS_DA_REGRA,
	MAX_REGRAS_DO_AGENTE,
	type RegraDoAgente,
} from "./agents/regras";
export {
	DIAS_DA_SEMANA,
	diaPedido,
	type Entendimento,
	entender,
	exemplos,
	INTENCOES,
	type Intencao,
	nomeNaFrase,
	RECUSAS,
	type Recusa,
} from "./atalho/intencoes";
/**
 * A formatação do WhatsApp, para a bolha do ensaio desenhar o que a cliente
 * veria. Puro: só divide o texto em segmentos.
 */
export {
	type LinhaFormatada,
	lerFormatacao,
	type Marca,
	type Segmento,
	semFormatacao,
} from "./atendimento/formato";
export {
	MAX_BYTES_DO_PACOTE,
	MAX_CONVERSAS_NO_PACOTE,
} from "./atendimento/transcricao";
/**
 * De `assinatura.ts` só saem **tipos**.
 *
 * O módulo importa `node:crypto`, e re-exportar qualquer valor dele arrasta o
 * crypto para o pacote do navegador — exatamente o que esta entrada existe
 * para impedir. `export type` some na compilação; `export` de valor não.
 *
 * A tela que precisa conferir cadeia chama uma Server Action. Conferência de
 * integridade rodando no cliente não prova nada mesmo: quem adultera o
 * documento adultera o verificador junto.
 */
export type {
	AssinaturaParaGravar,
	DocumentoAssinado,
	Evidencia,
	MetodoDeIdentidade,
	PedidoDeAssinatura,
	Quebra,
	ResultadoDaAssinatura,
} from "./clinical/assinatura";
export { type Cadeia, montarCadeias, versaoVigente } from "./clinical/cadeia";
export {
	type ConferenciaDoModelo,
	conferirModelo,
	type EspecieDeDocumento,
	MARCADORES,
	type Marcador,
	type ModeloDeDocumento,
	NOME_DA_ESPECIE,
	prometeResultado,
	type ResultadoDaRenderizacao,
	type ResultadoDoModelo,
	renderizar,
	type ValoresDoDocumento,
	validarModelo,
} from "./clinical/documento";
export {
	BYTES_MAXIMOS,
	conferirFoto,
	type FotoRecebida,
	MIMES_ACEITOS,
	type MomentoDaFoto,
	type MotivoDeRecusaDeFoto,
	type ResultadoDaFoto,
} from "./clinical/foto";
export {
	type Campo,
	type CorpoRejeitado,
	type CorpoValidado,
	MODELOS,
	type Modelo,
	modeloParaCategoria,
	type Rejeicao,
	type TipoDeCampo,
	validarCorpo,
} from "./clinical/modelo";
export {
	type Combo,
	type ComboValidado,
	fraseDaEconomia,
	type ItemDoCombo,
	itensDaVendaDoCombo,
	type SituacaoDoCombo,
	somaDasPartes,
	validarCombo,
} from "./commerce/combo";
export {
	type Atencao,
	atencaoDoLote,
	fraseDoLote,
	type Lote,
	type Manchetes,
	manchetes,
	ordenarPorAtencao,
} from "./commerce/estoque";
export { COLUNAS, type ErroDaPlanilha, type LinhaDaPlanilha } from "./commerce/estoque-planilha";
export {
	type EscolhaDePacote,
	escolherPacote,
	fraseDoSaldo,
	type MotivoDeNaoConsumir,
	type SaldoDePacote,
	venceu,
} from "./commerce/pacote";
export {
	fraseDaInadimplencia,
	fraseDaOferta,
	type PedidoDePlano,
	type Plano,
	type SituacaoDaMensalidade,
	validarPlano,
	virarCiclo,
} from "./commerce/plano";
export {
	baixasDaVenda,
	calcularVenda,
	type EspecieDeItem,
	emReais,
	fraseDoTotal,
	type ItemComTotal,
	type ItemDaVenda,
	type MotivoDeRecusaDeVenda,
	type PedidoDeVenda,
	type RecusaDaVenda,
	type ResultadoDaVenda,
	receitaDaVenda,
	type SessoesConcedidas,
	sessoesDaVenda,
	type VendaCalculada,
} from "./commerce/venda";
export {
	type ClinicaNaFila,
	clinicasNaVez,
	fraseDaNoiteInteira,
	HORA_DA_VARREDURA,
	type LoteDaNoite,
	porShard,
	type ResultadoDaClinica,
	type ResumoDaNoiteInteira,
	rodarNoite,
} from "./engine/agenda-noturna";
export {
	type CamposParaOModelo,
	camposParaOModelo,
	camposSensiveisEm,
	MAX_CAMPOS_NO_PROMPT,
	MAX_CHARS_DO_VALOR,
	type MotivoDeOcultacao,
} from "./engine/campos-no-prompt";
export {
	CATEGORIA_DA_ESPECIE,
	DESCONEXOES_ATE_SUSPEITAR,
	type Desconexao,
	type EstadoDoCanal,
	INTERVALO_MAX_MS,
	INTERVALO_MIN_MS,
	intervaloEntreEnvios,
	JANELA_LIVRE_HORAS,
	type LeituraDaDesconexao,
	lerDesconexao,
	limiteDoDia,
	type MotivoDeBloqueioDoCanal,
	type PodeEnviar,
	podeEnviar,
	precisaDeTemplate,
	RAMPA_DE_AQUECIMENTO,
	TETO_DIARIO,
} from "./engine/canal";
export {
	ANTECEDENCIA_MAX_DIAS,
	ANTECEDENCIA_MIN_DIAS,
	avaliarCiclo,
	type CicloDoServico,
	type ComportamentoDoRetorno,
	cicloDoServico,
	type FonteDoIntervalo,
	NOME_DA_FONTE,
	type RetornoDevido,
	SEM_CICLO,
	SEMENTE,
	type SituacaoDoCiclo,
	type UltimoAtendimento,
	varrerCiclos,
	varrerLembretesSemanais,
} from "./engine/ciclo-clinico";
export {
	type AvaliacaoDeRisco,
	avaliar,
	CORTE_QUEDA,
	type CompraDoHistorico,
	cicloDeCompra,
	type DiaCivil,
	type HistoricoDaCliente,
	JANELA_DIAS,
	loteDeRisco,
	MIN_COMPRAS_PARA_CICLO,
	MIN_DIAS_ANTES,
	MIN_VALOR_QUEDA_CENTS,
	mediana,
	montarPerfil,
	type PerfilComportamental,
	PRESENTE_ATE_DIAS,
	type Sinal,
} from "./engine/comportamental";
export {
	type DadosDaOportunidade,
	FATOS_PERMITIDOS,
	FATOS_PROIBIDOS,
	fatosProibidosEm,
	limparNome,
	limparVozDaClinica,
	MAX_CHARS_DA_MENSAGEM,
	MAX_CHARS_DA_VOZ,
	montarComposicao,
} from "./engine/composicao";
export {
	type AprendizadoPorEspecie,
	aprendizado,
	atribuir,
	converteu,
	type Desfecho,
	type EventoDaCliente,
	JANELA_DE_ATRIBUICAO_DIAS,
	type OportunidadeParaAtribuir,
} from "./engine/desfecho";
export {
	type AtendimentoRecente,
	AVISO_DE_ANIVERSARIO_DIAS,
	AVISO_DE_PLANO_DIAS,
	aniversariantes,
	buracosNaAgenda,
	type ClienteParaVarredura,
	creditoParado,
	DIAS_ATE_ESFRIAR,
	DIAS_DE_POS_PROCEDIMENTO,
	DIAS_PARA_CREDITO_PARADO,
	DIAS_PARA_SUMIR,
	type EntradaDaVarredura,
	type EspecieDeOportunidade,
	JANELA_PRIMEIRA_VISITA_DIAS,
	OCUPACAO_MINIMA,
	type Oportunidade,
	planoVencendo,
	posProcedimento,
	primeiraVisitaEmRisco,
	ROTULO_DA_ESPECIE,
	sumidas,
	type VagaNaAgenda,
	varrer,
} from "./engine/detectores";
export {
	type Autonomia,
	avaliarMensagem,
	type CodigoDaRegra,
	type ContextoDaMensagem,
	HORAS_ENTRE_MENSAGENS,
	horaLocal,
	MAX_CHARS,
	type Partida,
	QUANTIDADE_DE_REGRAS,
	quandoSai,
	type ResultadoDaRegra,
	SEGUNDOS_PARA_DESFAZER,
	SEMPRE_MANUAL,
	SILENCIO_COMECA,
	SILENCIO_TERMINA,
	type Veredicto,
	type VeredictoDoGuardaCorpo,
} from "./engine/guarda-corpo";
export type { CausaCrua, EspecieDeCausa, FatosDoMes } from "./engine/narrative/fatos";
export {
	explicado,
	type Frase,
	type Narrativa,
	narrarMes,
	nomeDoMes,
	numerosDaNarrativa,
	semNumeroInventado,
} from "./engine/narrative/narrativa";
export {
	CONFIRMACAO_DE_SAIDA,
	ehConfirmacaoDeSaida,
	pediuParaSair,
} from "./engine/optout";
export {
	type AssuntoDaMensagem,
	assuntoCitavel,
	nomeApresentavel,
	primeiroNome,
	referenciaDaMensagem,
} from "./engine/privacidade";
export {
	type EstatisticaLocal,
	fraseDaProbabilidade,
	type OportunidadePontuada,
	ordenarPorValorEsperado,
	PESO_DO_PRIOR,
	PRIOR_DA_INDUSTRIA,
	pontuar,
	probabilidade,
} from "./engine/probabilidade";
export {
	aplicarRevisao,
	type Descarte,
	type DesempenhoDoRevisor,
	type FilaRevisada,
	type ItemDaFila,
	LIMITE_ACEITAVEL_DE_ERRO,
	medirRevisor,
	type ReviewVerdict,
	type Supressao,
	type SupressaoComDesfecho,
	semRevisor,
	VEREDICTO_VAZIO,
} from "./engine/revisor";
export {
	AGUARDANDO_APROVACAO,
	APROVACOES_PARA_SUGERIR,
	autonomiaDe,
	avaliarAutonomia,
	CONFIGURACAO_INICIAL,
	type ConfiguracaoDeAutonomia,
	type Destino,
	type Excedente,
	fraseDoExcedente,
	type HistoricoDaEspecie,
	type ItemAvaliado,
	type MudancaDeAutonomia,
	REJEICOES_PARA_REBAIXAR,
	type Roteada,
	type Roteamento,
	rotear,
	TETO_DO_RADAR,
} from "./engine/roteamento";
export {
	type Compositor,
	type ContagemDaVarredura,
	contagemFecha,
	type DadosDaCliente,
	type EntradaCompleta,
	fraseDaVarredura,
	type OpcoesDaVarredura,
	type ResultadoDaVarredura,
	rodarVarredura,
} from "./engine/varredura";
export {
	type Conciliacao,
	type ContaPrevista,
	conciliar,
	type DiaProjetado,
	type FechamentoDoDia,
	fraseDaProjecao,
	primeiroDiaNegativo,
	projetar,
} from "./finance/caixa";
export {
	type Direcao,
	emReais as emReaisFinanceiro,
	fraseDasTaxas,
	type Lancamento,
	liquidoCents,
	METODOS,
	type Metodo,
	type MotivoDeRecusaDeLancamento,
	NOME_DO_METODO,
	type PedidoDeLancamento,
	type RecusaDeLancamento,
	type ResultadoDoLancamento,
	type ResumoDeContas,
	resumirContas,
	type SituacaoDaConta,
	situacaoDaConta,
	taxaDoCartao,
	validarLancamento,
} from "./finance/lancamento";
export {
	aposEmissao,
	aposFalhaNaEmissao,
	type DecisaoDaFila,
	ESPERAS_MIN,
	esperaDaTentativa,
	estaNaVez,
	fraseDaNota,
	type NotaNaFila,
	referenciaDaVenda,
	type SituacaoNaFila,
	TENTATIVAS_MAXIMAS,
} from "./finance/nfse";
export {
	type AtendimentoImportado,
	acharCabecalho,
	type Celula,
	chaveDoNome,
	classificarServicos,
	codigoENome,
	contaComoVenda,
	dataBR,
	dinheiroBR,
	type Linha,
	lerAtendimentos,
	lerVendas as lerVendasDoBelle,
	NAO_E_VENDA,
	type ServicoClassificado,
	servicosDaVenda,
	type VendaImportada,
} from "./importacao/belle";
export {
	acharNaoCasados,
	montarRelatorio,
	type NaoCasado,
	type RelatorioDeConferencia,
	relatorioEmTexto,
} from "./importacao/relatorio";
export {
	adotadosDe,
	arquivosNecessarios,
	arrastadosPor,
	type ContagemDeClientes,
	type ContagemDoObjeto,
	chaveComIndice,
	cpfRepetidoDe,
	ESCOPO_VAZIO,
	type EscopoDaImportacao,
	EXIGE,
	escopoVazio,
	fecharEscopo,
	indiceDeCodigos,
	OBJETOS_IMPORTAVEIS,
	type ObjetoImportavel,
	type ResultadoDaSincronizacao,
	ROTULO_DO_OBJETO,
	resultadoZerado,
	totalDe,
} from "./importacao/sincronizacao";
export {
	origemDoIntervalo,
	precisaDeRevisao,
	quantosParaRevisar,
	SERVICOS_DE_PARTIDA,
	type ServicoDePartida,
} from "./onboarding/servicos";
export {
	AGRUPAMENTO_PADRAO,
	type Agrupamento,
	CATALOGO,
	doCatalogo,
	type ItemDoCatalogo,
	JANELA_PADRAO,
	type Janela,
	limparPainel,
	PAINEL_PADRAO,
	type WidgetNoPainel,
} from "./painel/catalogo";
export type { ContadoresDaShell } from "./painel/contadores";
export { limparParaPrompt } from "./privacy/prompt";
export {
	converterValor,
	type DefinicaoDeCampo,
	type DefinicaoNova,
	ehTipoDeCampo as ehTipoDeCampoDaCliente,
	lerValor as lerValorDeCampo,
	MAX_CHARS_DO_ROTULO,
	MAX_CHARS_DO_TEXTO,
	MAX_OPCOES,
	type MotivoDeRejeicao as MotivoDeRejeicaoDeCampo,
	mesmoRotulo,
	normalizarOpcoes,
	type PerdaNaTroca,
	type Rejeicao as RejeicaoDeCampo,
	type SimulacaoDeTroca,
	simularTrocaDeTipo,
	TIPOS_DE_CAMPO as TIPOS_DE_CAMPO_DA_CLIENTE,
	type TipoDeCampo as TipoDeCampoDaCliente,
	textoDoValor,
	trocaPrecisaDeConfirmacao,
	type ValorDeCampo,
	type ValorParaMigrar,
	validarDefinicao,
	validarValores,
} from "./registry/campos";
/**
 * Formatação de documento e telefone, também no bundle do navegador.
 *
 * Os dois módulos são puros — nada de `node:` — e a grade de clientes formata
 * milhares de linhas no cliente. Passar isso pelo servidor seria mandar o
 * mesmo dado duas vezes, formatado e cru.
 */
export { apenasDigitos, formatCNPJ, formatCPF, isValidCPF } from "./registry/documento";
export {
	type BarraDeVisitas,
	type Estatistica,
	estatisticasDaFicha,
	type FatosDaCliente,
	intervaloEntreVisitas,
	intervalosEntreVisitas,
	MIN_VISITAS_PARA_INTERVALO,
	porQueUmaBarraSo,
	probabilidadeDeRetorno,
	taxaDeFalta,
	ticket,
	visitasPorMes,
} from "./registry/estatisticas";
export { nomeDeExibicao } from "./registry/nome";
export type { ResumoDaCliente, SituacaoDeContato } from "./registry/resumo";
export { formatPhoneBR, normalizePhoneBR, toE164BR } from "./registry/telefone";
export {
	linhaDeServico,
	liquidoDoPeriodo,
	type NumeroComConta,
	participacao,
	sessoesRealizadas,
	ticketDoPeriodo,
} from "./relatorios/contas";
