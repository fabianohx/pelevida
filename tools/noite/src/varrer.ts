import { llmDoMotor } from "@pelevia/adapters";
import {
	type ClinicaNaFila,
	type ContagemDaVarredura,
	centsParaMillicents,
	contagemFecha,
	diaLocal,
	evidenciaDoCard,
	fatosDaCliente,
	fraseDaVarredura,
	type ItemDaFila,
	montarComposicao,
	type PortasDoRuntime,
	type ResultadoDaVarredura,
	rodarGestor,
	rodarVarredura,
	TETO_MENSAL_MILLICENTS,
	ultimoServicoPorCliente,
} from "@pelevia/core";
import type { LlmProvider } from "@pelevia/ports";
import {
	contarNoites,
	garantirAgenteEmbutido,
	gastoDoMes,
	gravarExecucao,
	gravarMensagem,
	gravarOportunidade,
	gravarRelatorioDaNoite,
	lerDadosDaComposicao,
	lerDadosParaGuardaCorpo,
	lerDefinicoes,
	lerEntradaDaVarredura,
	lerPromptMestre,
	lerValoresDeTodas,
	motorDaClinica,
	registrarExcedente,
	withTenant,
} from "@pelevia/tenancy";

/**
 * A varredura de uma clínica, do banco ao banco.
 *
 * Três tempos, e a divisão é o ponto do arquivo:
 *
 * ```
 * 1. ler     uma transação, tudo de uma vez, foto do mesmo instante
 * 2. pensar  fora de transação — é aqui que a rede acontece
 * 3. gravar  outra transação, curta
 * ```
 *
 * O meio **não pode** estar dentro de `withTenant`. Compor dezenas de mensagens
 * são dezenas de chamadas de rede de segundos cada, e uma transação aberta esse
 * tempo todo segura uma conexão do pool por clínica — com a frota varrendo às
 * 3h, é assim que o pool acaba. É a mesma razão que já está escrita em
 * `montarComposicao`.
 *
 * O que roda entre os dois é função pura de `@pelevia/core`, testada sem rede.
 * Aqui só há leitura, escrita e o `catch`.
 */

export interface ResumoDaClinica {
	contagem: ContagemDaVarredura;
	/** O que o gestor observou. Vazio quando ele não rodou ou não achou nada. */
	relatorio: string;
	frase: string;
}

/** Cliente que a leitura não conhece. O guarda-corpo trata como quem não consentiu. */
const SEM_DADOS = { optedOut: false, consentiuContato: false, horasDesdeAUltima: null };

export async function varrerAClinica(c: ClinicaNaFila, agora: Date): Promise<ResumoDaClinica> {
	const hoje = diaLocal(agora, c.fuso);
	const motor = await motorDaClinica(c.tenantId);
	const llm = llmDoMotor(motor);

	// ── 1. ler ──────────────────────────────────────────────────────────

	const lido = await withTenant(c.tenantId, async (tx) => {
		/**
		 * `podeClinico: false` sem discussão. Isto não é uma sessão de gente com
		 * permissão: é um processo de plataforma compondo texto que vai para um
		 * modelo, e campo clínico não sai do Postgres para esse caminho.
		 */
		const definicoes = await lerDefinicoes(tx, { podeClinico: false });

		/**
		 * Em fila, não em `Promise.all`: uma transação é uma conexão só, e o
		 * driver serializa de qualquer jeito — avisando que vai parar de aceitar.
		 */
		return {
			definicoes,
			entrada: await lerEntradaDaVarredura(tx, hoje, c.fuso),
			guarda: await lerDadosParaGuardaCorpo(tx, agora),
			composicao: await lerDadosDaComposicao(tx),
			valores: await lerValoresDeTodas(tx, definicoes),
			promptMestre: await lerPromptMestre(tx),
			noites: await contarNoites(tx),
			gestorId: await garantirAgenteEmbutido(tx, "gestor", "Gestor"),
			gasto: await gastoDoMes(tx, c.fuso),
		};
	});

	// ── 2. pensar ───────────────────────────────────────────────────────

	const ultimoServico = ultimoServicoPorCliente(lido.entrada.recentes);
	const porCliente = new Map(lido.entrada.clientes.map((x) => [x.clientId, x]));

	/** O corpo de cada mensagem, guardado na composição: o roteamento não o carrega. */
	const corpos = new Map<string, string>();
	/**
	 * A evidência de cada item, montada dos mesmos fatos que foram ao modelo.
	 * Guardada aqui pelo mesmo motivo do corpo: o roteamento não a carrega.
	 */
	const evidencias = new Map<string, Record<string, string>>();
	let relatorio = "";

	const resultado = await rodarVarredura(
		{
			clientes: lido.entrada.clientes,
			recentes: lido.entrada.recentes,
			vagas: lido.entrada.vagas,
			retornosDevidos: [],
			perfis: lido.entrada.perfis,
			estatisticas: lido.entrada.estatisticas,
			config: lido.entrada.config,
			fusoDaClinica: c.fuso,
		},
		{
			hoje,
			agora,
			dadosDaCliente: (id) => lido.guarda.get(id) ?? SEM_DADOS,

			compor: async (item: ItemDaFila) => {
				const cliente = porCliente.get(item.clientId);
				/**
				 * Sem cliente não há o que compor. Acontece em `schedule_gap`, que é
				 * da clínica e não de uma pessoa: o card vai para o Radar com a
				 * explicação, e a mensagem que não existe é bloqueada adiante por
				 * falta de destinatário.
				 */
				if (cliente === undefined) return "";

				const input = montarComposicao(
					{
						especie: item.especie,
						clientId: item.clientId,
						nomeCompleto: lido.composicao.nomes.get(item.clientId) ?? "",
						servicos: lido.composicao.servicos.get(item.clientId) ?? [],
						fatosDisponiveis: fatosDaCliente({
							cliente,
							ultimoServico: ultimoServico.get(item.clientId) ?? null,
							hoje,
						}),
						definicoesDeCampos: lido.definicoes,
						camposDaCliente: lido.valores.get(item.clientId) ?? {},
					},
					lido.promptMestre,
				);

				const r = await llm.compose(input);
				corpos.set(item.id, r.body);
				return r.body;
			},

			revisar: async (fila) => {
				const g = await rodarGestor(
					{
						fila,
						promptMestre: lido.promptMestre,
						/**
						 * Sem trechos recuperados por enquanto. A recuperação precisa de
						 * uma pergunta para buscar contra, e o gestor não tem uma — ele
						 * olha a fila inteira. O que carrega fato permanente da clínica
						 * ("estamos em reforma até setembro") é o prompt-mestre, e ele
						 * vai inteiro.
						 */
						trechos: [],
						noitesRodadas: lido.noites,
					},
					motor.model,
					portasDoGestor(c, llm, lido.gestorId, lido.gasto),
				);
				relatorio = g.relatorio;
				return g.veredicto;
			},
		},
	);

	// ── 3. gravar ───────────────────────────────────────────────────────

	/**
	 * A evidência é montada para **todo** item roteado, e não só para os que
	 * viraram mensagem. Um card bloqueado sem evidência é uma linha dizendo que
	 * algo foi barrado sem dizer o quê.
	 */
	for (const rota of [
		...resultado.roteamento.autopilot,
		...resultado.roteamento.radar,
		...resultado.roteamento.bloqueadas,
		...resultado.roteamento.adiadas,
	]) {
		const cliente = porCliente.get(rota.item.clientId);
		const evidencia =
			cliente === undefined
				? { conta: rota.item.explicacao }
				: evidenciaDoCard(
						{
							cliente,
							ultimoServico: ultimoServico.get(rota.item.clientId) ?? null,
							hoje,
						},
						rota.item.explicacao,
					);
		/** A nota do revisor é uma linha própria, não um pedaço da explicação. */
		if (rota.item.nota !== undefined) evidencia["o gestor notou"] = rota.item.nota;
		evidencias.set(rota.item.id, evidencia);
	}

	await persistir(c.tenantId, resultado, corpos, evidencias, relatorio, hoje, agora);

	/**
	 * A conta tem que fechar: tudo que foi detectado terminou em algum lugar.
	 * Uma oportunidade que some no meio é o pior defeito deste caminho, porque
	 * ninguém reclama de um card que nunca existiu.
	 */
	if (!contagemFecha(resultado.contagem)) {
		console.error(`[noite] ${c.tenantId}: a contagem não fecha`, resultado.contagem);
	}

	return {
		contagem: resultado.contagem,
		relatorio,
		frase: fraseDaVarredura(resultado.contagem),
	};
}

/**
 * As portas do gestor.
 *
 * `gastoDoMes` devolve o número **lido antes** de a noite começar, e não uma
 * consulta nova: o teto é conferido uma vez por noite, e reler no meio faria a
 * mesma noite se comparar consigo mesma.
 *
 * `executarFerramenta` estoura de propósito. O gestor tem zero capacidades
 * concedidas, então o runtime recusa antes de chegar aqui; se chegar, é bug, e
 * bug que executa em silêncio é pior que bug que para.
 */
function portasDoGestor(
	c: ClinicaNaFila,
	llm: LlmProvider,
	gestorId: string | null,
	gasto: number,
): PortasDoRuntime {
	return {
		llm,
		gastoDoMes: async () => gasto,
		tetoMensalMillicents: () => TETO_MENSAL_MILLICENTS,
		executarFerramenta: async (cap) => {
			throw new Error(`O gestor não tem capacidade nenhuma, e pediu ${cap}.`);
		},
		registrarExecucao: async (dados) => {
			if (gestorId === null) {
				console.error(`[noite] ${c.tenantId}: sem linha do gestor em agents; execução não gravada`);
				return;
			}
			await withTenant(c.tenantId, (tx) =>
				gravarExecucao(tx, {
					agentId: gestorId,
					outcome: dados.outcome,
					tokensIn: dados.uso.tokensIn,
					tokensOut: dados.uso.tokensOut,
					custoMillicents: centsParaMillicents(dados.uso.costCents),
					detalhe: dados.detalhe,
					chamadas: dados.chamadas,
				}),
			);
		},
	};
}

/**
 * Grava o que a noite decidiu.
 *
 * Uma transação para a clínica inteira: metade dos cards gravados é pior que
 * nenhum, porque a manhã seguinte parece normal.
 *
 * As bloqueadas e as adiadas **também entram**, com a rota que explica por quê.
 * Sem elas, a única prova de que o guarda-corpo funcionou seria a ausência de
 * um card — que é indistinguível de o motor não ter rodado.
 */
async function persistir(
	tenantId: string,
	r: ResultadoDaVarredura,
	corpos: Map<string, string>,
	evidencias: Map<string, Record<string, string>>,
	relatorio: string,
	hoje: string,
	agora: Date,
): Promise<void> {
	await withTenant(tenantId, async (tx) => {
		const rotas = [
			...r.roteamento.autopilot,
			...r.roteamento.radar,
			...r.roteamento.bloqueadas,
			...r.roteamento.adiadas,
		];

		for (const rota of rotas) {
			const id = await gravarOportunidade(tx, {
				clientId: rota.item.clientId === "" ? null : rota.item.clientId,
				especie: rota.item.especie,
				detectadaEm: agora,
				valorEsperadoCents: rota.item.valorEsperadoCents,
				probabilidade: rota.item.probabilidade,
				scoreCents: rota.item.valorEsperadoCents,
				evidencia: evidencias.get(rota.item.id) ?? { conta: rota.item.explicacao },
				rota: rota.destino,
				motivoDaRota: rota.motivo,
				expiraEm: null,
			});

			/**
			 * `null` quer dizer que a oportunidade já existia hoje — a varredura
			 * rodou duas vezes. Gravar a mensagem assim mesmo daria dois textos
			 * para o mesmo card.
			 */
			const corpo = corpos.get(rota.item.id);
			if (id === null || corpo === undefined || corpo === "" || rota.item.clientId === "") {
				continue;
			}

			await gravarMensagem(tx, {
				clientId: rota.item.clientId,
				opportunityId: id,
				canal: "whatsapp",
				corpo,
				veredicto: rota.veredicto,
			});
		}

		/** O que o teto reteve. É o número que diz se cinco é pouco. */
		for (const e of r.roteamento.retidas) {
			await registrarExcedente(tx, null, e.posicao);
		}

		if (relatorio !== "") await gravarRelatorioDaNoite(tx, hoje, relatorio);
	});
}
