/**
 * Catálogo, registro de pools, resolução de schema, provisionamento, move e
 * fan-out de migração. É o único pacote autorizado a importar `pg` e `kysely`.
 */

/**
 * O construtor de SQL, reexportado para **ferramenta** — seed, CLI de frota,
 * script de manutenção.
 *
 * Não afrouxa nada: a regra 1 é sobre quem abre conexão, e a transação já vem
 * daqui. O que ela evita é o resto do sistema conhecer o query builder.
 *
 * **`apps/` não usa.** Página e server action chamam função de repositório;
 * `tools/ci/check-tenant-guard.sh` recusa `sqlTag` dentro de `apps/`, porque no
 * dia em que uma página escreve SQL, a próxima escreve SQL sem `withTenant`.
 */
export { sql as sqlTag } from "kysely";

export {
	type AcessoAClinica,
	type ContaEncontrada,
	type ContextoDaClinica,
	contextoDaClinica,
	findAccountByEmail,
	nomeDaClinicaAtiva,
	tenantsForUser,
} from "./accounts";
export {
	type AtendimentoDoDia,
	type BloqueioDoDia,
	type DiaDaAgenda,
	type ItemDaSemanaBruto,
	lerDiaDaAgenda,
	lerOcupacaoDoMes,
	lerSemanaDaAgenda,
	type SemanaDaAgenda,
} from "./agenda-repo";
export {
	type AgenteDeConversa,
	type AgenteNaFrota,
	agenteDoCanal,
	apagarRegra,
	criarAgenteDeConversa,
	criarRegra,
	escolherQuemAtende,
	garantirPrimeiroAgente,
	lerAgenteDeConversa,
	lerFrota,
	lerRegras,
	ligarAgente,
	ligarRegra,
	PROMPT_INICIAL,
	type RegraNaTela,
	salvarAgenteDeConversa,
} from "./agente-repo";
export { APP_ROLE, ensureAppRole, grantAppAccess } from "./app-role";
export {
	agendaDeHoje,
	aplicarRemarcacao,
	gastoDaCliente,
	type PropostaDeRemarcacao,
	proporRemarcacao,
	type RespostaDoAtalho,
	type ResultadoDaProposta,
	type ResultadoDaRemarcacao,
	receitaDoMesCorrente,
} from "./atalho-repo";
export {
	gravarAtendimento,
	type LinhaDoDia,
	lerAtendimentoDoAgendamento,
	lerDiaDaProfissional,
	lerParaConcluir,
	marcarComoFalta,
	profissionalDoUsuario,
} from "./atendimento-repo";
export {
	type AgenteNaTela,
	type AgenteParaCriar,
	type ChamadaNoLog,
	type ClasseDePrivacidade,
	type CustoDoMes,
	criarAgente,
	criarFonte,
	type EspecieDeFonte,
	type EstadoDaFonte,
	type ExecucaoNoLog,
	type ExecucaoParaGravar,
	editarAgente,
	type FonteDaFila,
	type FonteDoAcervo,
	type FonteParaCriar,
	fontesNaFila,
	garantirAgenteEmbutido,
	gastoDoMes,
	gravarExecucao,
	lerAcervo,
	lerAgentes,
	lerCustoPorMes,
	lerExecucoes,
	marcarParaReindexar,
	trocarCapacidades,
} from "./base-repo";
export {
	lerVinculos,
	type OpcoesDoPull,
	portasDoPull,
	registrarCanal,
	type VinculoDeCalendario,
} from "./calendar-repo";
export {
	arquivarDefinicao,
	CampoInexistenteError,
	ClienteInexistenteError,
	criarDefinicao,
	editarDefinicao,
	type FiltroDeDefinicoes,
	gravarValores,
	lerDefinicoes,
	lerValores,
	lerValoresDeTodas,
	reativarDefinicao,
	rotulosEmUso,
	simularTroca,
	trocarTipo,
} from "./campos-repo";
export {
	type AceiteDeRisco,
	type CanalNaTela,
	canalConectado,
	canalPorNumero,
	conectarCanalOficial,
	conectarCanalQr,
	contabilizarEnvio,
	devolverAFila,
	type EspecieDeEventoDeEntrega,
	type EstadoDeConexao,
	estadoDoCanal,
	guardarPareamento,
	hashDoTexto,
	lerCanais,
	lerPareamento,
	lerSaidas,
	lerTextoDeRiscoAtual,
	type MensagemNaFila,
	marcarConectado,
	mensagensParaEnviar,
	type Pareamento,
	type PedidoDeSaida,
	processarResposta,
	publicarTextoDeRisco,
	registrarEnvio,
	registrarEvento,
	registrarSaida,
	type SaidaRegistrada,
	saidasDoDia,
	suspenderCanal,
	type TextoDeRisco,
} from "./canal-repo";
export {
	type AnexoParaGravar,
	anexar,
	foiCorrigido,
	gravarRegistro,
	lerCadeia,
} from "./clinical-repo";
export {
	type ComboNaVitrine,
	criarCombo,
	lerCombo,
	lerVitrine,
	type ResultadoDaVendaDeCombo,
	venderCombo,
} from "./combo-repo";
export {
	acharLink,
	gerarLinks,
	type LinkEncontrado,
	type LinkGerado,
	type PlacarDoConsentimento,
	placarDoConsentimento,
	registrarDecisao,
} from "./consentimento-repo";
export {
	closeControlDb,
	controlDb,
	migrateControlToLatest,
	type ResultadoMigracao,
} from "./control";
export {
	abrirConversa,
	apagarConversasDaCliente,
	apagarExemplo,
	type CanalDaConversa,
	type ClienteParaEnsaio,
	type ConversaAberta,
	type ConversaParaVetorizar,
	clientesParaEnsaio,
	conversasSemVetor,
	type ExemploNaTela,
	encerrarConversa,
	exemplosFixos,
	exemplosParaGuia,
	exemplosSemVetor,
	gastoDoMesDoAtendimento,
	gravarExemplos,
	gravarTurno,
	gravarVetorDoExemplo,
	gravarVetorDoResumo,
	type LembrancaDoBanco,
	lerConversa,
	lerExemplos,
	lerMensagens,
	nomesDeClientes,
	type OrigemDaConversa,
	type ParaAbrirConversa,
	type ParaGravar,
	recuperarDaCliente,
	recuperarExemplos,
	salvarGuiaDeEstilo,
	salvarResumo,
	trocarExemplo,
	ultimoEnsaio,
	vincularCliente,
} from "./conversa-repo";
export { type OpcoesDoRepo, portasDeIngestao, trechosParaReprocessar } from "./corpus-repo";
export { type OpcoesDeBusca, portaDeBusca } from "./corpus-search";
export { dataCivil, deDataCivil } from "./data-civil";
export {
	criarModelo,
	editarModelo,
	gravarAssinatura,
	lerCadeiaDeDocumentos,
	lerDocumentosDaCliente,
	lerModelos,
	ultimoElo,
} from "./documento-repo";
export {
	CatalogUnavailableError,
	DatasourceUnavailableError,
	MotorIndisponivelError,
	SecretNotFoundError,
	TenantMovingError,
	TenantNotFoundError,
} from "./errors";
export {
	ajustar,
	baixar,
	entradaDeEstoque,
	type LoteParaCriar,
	lerLotes,
	lerMedidasDosLotes,
	lerProdutos,
	type OrigemDaBaixa,
	type ProdutoDoCadastro,
	type ResultadoDaBaixaNoBanco,
} from "./estoque-repo";
export {
	type ExportDaClinica,
	ExportIncompativelError,
	exportarClinica,
	restaurarClinica,
	tabelasEmOrdem,
	VERSAO_DO_EXPORT,
} from "./export-repo";
export {
	clinicaDaReferencia,
	esquecerReferencia,
	type Provedor,
	registrarReferencia,
} from "./external-refs";
export {
	DIAS_ATE_O_CARTAO_CAIR,
	gerarRecebivel,
	gravarLancamento,
	type LancamentoParaGravar,
	lerEmAberto,
	lerFechamento,
	lerLancamentos,
	quitar,
	type RecebivelDaVenda,
	vendasLiquidasDoDia,
} from "./financeiro-repo";
export { assertNomeDeBanco, ensureDatabase, NomeDeBancoInvalidoError } from "./fleet";
export { type LinhaDaGrade, lerFatosDaCliente, lerGradeDeClientes } from "./grade-repo";
export {
	ClinicaNaoVaziaError,
	type DadosImportados,
	type EscopoDoRepo,
	gravarImportacao,
	ORIGEM_BELLE,
	type RodadaDeImportacao,
	registrarImportacao,
	sincronizarImportacao,
	ultimaImportacao,
} from "./importacao-repo";
export {
	clearLocationCache,
	invalidateLocation,
	locate,
	locationCacheSize,
	type TenantLocation as Located,
} from "./locate";
export {
	cancelarMensalidade,
	criarMensalidade,
	criarPlano,
	type EspecieDeEvento,
	type EventoParaGravar,
	gastarCredito,
	gravarEvento,
	lerMensalidades,
	lerPlanos,
	type MensalidadeParaCriar,
	mensalidadePorAssinatura,
	type ResultadoDoGasto,
	registrarCobranca,
	type SaldoDaMensalidade,
} from "./mensalidade-repo";
export {
	MigrationGapError,
	type MigrationReport,
	migrateAll,
	TemplateMigrationError,
} from "./migrate";
export {
	type MotorConfigurado,
	type MotorDeps,
	motorDaClinica,
	motorDeAtendimento,
	motorDoAgente,
	type PrecoDoMotor,
} from "./motor-repo";
export { fatosDoMes, JANELA_DE_ATRIBUICAO_DIAS } from "./narrativa-repo";
export {
	type EmissaoBemSucedida,
	enfileirar,
	lerNotaDaVenda,
	lerParadas,
	proximoLote,
	reenfileirar,
	registrarEmissao,
	registrarFalha,
} from "./nfse-repo";
export { clinicasParaVarrer, marcarVarredura } from "./noite-repo";
export {
	confirmarServico,
	type ServicoParaRevisar,
	semearServicos,
	servicosParaRevisar,
} from "./onboarding-repo";
export {
	consumirSessao,
	criarPacote,
	criarPacotesDaVenda,
	devolverSessao,
	lerPerfisDeConsumo,
	lerSaldos,
	type PacoteParaCriar,
	type PerfilBruto,
	type ResultadoDoConsumo,
} from "./pacote-repo";
export {
	atendimentosPorBalde,
	type ConsumoDeServico,
	consumoDeServicos,
	type FatiaDoPainel,
	type LinhaDoProfissional,
	type PontoDaSerie,
	porFormaDePagamento,
	rankingDeProfissionais,
	receitaPorBalde,
	receitaPorProfissional,
} from "./painel-dados";
export { gravarPainel, lerPainel } from "./painel-repo";
export {
	type DatasourceCapacity,
	NoCapacityError,
	pickDatasource,
	pickDatasourceWithPin,
} from "./placement";
export {
	circuitState,
	closeAllPools,
	type EstadoDisjuntor,
	healthy,
	poolFor,
	resetPoolRegistry,
	type SecretResolver,
} from "./pools";
export { gravarPreferencia, lerPreferencia } from "./preferencias";
export {
	ensureTemplate,
	type NewTenant,
	provisionTenant,
	SchemaCollisionError,
	type TenantLocation,
} from "./provision";
export {
	type CardDoRadar,
	type DecisaoDoCard,
	desfazerEnvio,
	editarMensagem,
	enfileirarMensagem,
	gravarMensagem,
	gravarOportunidade,
	gravarRelatorioDaNoite,
	type HistoricoDeVisitas,
	historicoDeVisitas,
	lerEstatisticasLocais,
	lerRadar,
	lerRelatorioDaNoite,
	lerResumoDaNoite,
	MESES_DE_HISTORICO,
	type OportunidadeParaGravar,
	type ResumoDaNoite,
	registrarExcedente,
	resolverCard,
} from "./radar-repo";
export {
	assertValidSchemaName,
	InvalidSchemaNameError,
	isValidSchemaName,
	type SchemaName,
	schemaNameFor,
} from "./schema-name";
export { type TenancyDeps, type TenantTx, type WithTenantOpts, withTenant } from "./session";
export { contadoresDaShell } from "./shell-repo";
export {
	contarNoites,
	type DadosDaComposicao,
	type DadosParaGuardaCorpo,
	type EntradaLida,
	lerDadosDaComposicao,
	lerDadosParaGuardaCorpo,
	lerEntradaDaVarredura,
	lerPromptMestre,
} from "./varredura-repo";
export {
	cancelarVenda,
	gravarVenda,
	type LinhaDeVenda,
	lerCatalogoDoCaixa,
	lerClientesParaVenda,
	lerVendas,
	type OpcaoDoCatalogo,
	type Receita,
	receitaDoPeriodo,
	receitaPorCliente,
	receitaPorServico,
	type VendaParaGravar,
} from "./venda-repo";
export {
	cancelarAtendimento,
	portasDaConfirmacao,
	portasDaVaga,
	type VagaLiberada,
} from "./waitlist-repo";
