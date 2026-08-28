"use server";

import { llmDoMotor, vetorDe } from "@pelevia/adapters";
import { comClinica } from "@pelevia/app-kit";
import {
	avaliarResposta,
	classificarAssunto,
	type ExemploDeEstilo,
	executarAgente,
	falasQueViramMemoria,
	type LembrancaDaCliente,
	MENSAGENS_DE_PROVA,
	type MensagemGravada,
	pedidoDeResumo,
	planejarConversa,
	planejarMemoria,
	recuperarParaTenant,
} from "@pelevia/core";
import {
	type AgenteDeConversa,
	abrirConversa,
	encerrarConversa,
	exemplosFixos,
	gastoDoMesDoAtendimento,
	gravarTurno,
	lerAgenteDeConversa,
	lerConversa,
	lerMensagens,
	lerPromptMestre,
	lerRegras,
	motorDaClinica,
	motorDeAtendimento,
	portaDeBusca,
	recuperarDaCliente,
	recuperarExemplos,
	salvarAgenteDeConversa,
	salvarResumo,
	vincularCliente,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { type PortasSemModelo, portasDoAtendimento } from "../../../../lib/agente";

/**
 * O ensaio, do lado do servidor.
 *
 * A ordem é a mesma dos três tempos da varredura noturna, e pelo mesmo motivo:
 * **lê numa transação, pensa fora dela, grava noutra**. Uma chamada ao modelo
 * demora segundos, e uma transação aberta esse tempo segura uma conexão do pool
 * por pessoa que estiver ensaiando.
 *
 * Nada daqui envia mensagem. Não existe canal nesta tela — o ensaio é para a
 * clínica descobrir como o agente fala antes de ele falar com alguém.
 */

export interface TrechoNaTela {
	id: string;
	corpo: string;
}

export interface ProblemaNaTela {
	regra: string;
	motivo: string;
}

export interface RespostaDoEnsaio {
	/** A conversa em que este turno entrou. A tela guarda e devolve no próximo. */
	conversaId: string;
	acao: "responder" | "escalar";
	/** O texto que a cliente veria. Vazio quando escala ou quando é barrado. */
	texto: string;
	classe: string;
	/** Em português, sempre preenchido: é o que explica a decisão. */
	motivo: string;
	/** O que aconteceria no WhatsApp: sai sozinha, espera alguém, ou nunca sai. */
	autonomia: "auto" | "approve" | "manual";
	barrado: boolean;
	problemas: ProblemaNaTela[];
	/** O que ele leu do acervo antes de responder. */
	trechos: TrechoNaTela[];
	/** Quantas mensagens foram literais e quantas já viraram resumo. */
	literais: number;
	resumidas: number;
	/** Verdadeiro no turno em que a janela deslizou e o resumo foi reescrito. */
	resumiu: boolean;
	/** Quantas conversas antigas daquela cliente ele leu antes de responder. */
	lembrancas: number;
	/** Quantos exemplos do jeito da clínica entraram neste turno. */
	exemplos: number;
	tokens: number;
	centavosDeDolar: number;
	erro?: string;
}

export interface Resposta {
	erro?: string;
	feito?: string;
}

export async function salvarPrompt(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("agentId") ?? "");
	const nome = String(form.get("nome") ?? "").trim();
	const prompt = String(form.get("prompt") ?? "").trim();

	if (nome === "") return { erro: "Dê um nome a ele." };

	const salvou = await comClinica("agents.write", (tx) =>
		salvarAgenteDeConversa(tx, { id, nome, prompt }),
	);
	if (!salvou) return { erro: "Este agente não existe mais." };

	/**
	 * O casco também, e não só esta tela: o nome do agente é o que o trilho
	 * escreve na lista e a barra de topo repete. Renomear e continuar vendo o
	 * nome antigo no menu é a tela discordando de si mesma.
	 */
	revalidatePath(`/agentes/${id}`, "layout");
	return { feito: "Salvo." };
}

/**
 * Começa uma conversa em branco. A anterior fica gravada, só sai da tela.
 *
 * **A cliente escolhida vem junto.** Sem isso, a conversa nova nascia sem
 * ninguém do outro lado enquanto a tela continuava mostrando o nome dela — e o
 * agente perdia a memória longa sem nada indicar o motivo.
 */
export async function novaConversa(agentId: string, clientId: string | null): Promise<string> {
	const c = await comClinica("agents.write", (tx, ctx) =>
		abrirConversa(tx, {
			canal: "ensaio",
			origem: "ensaio",
			agentId,
			clientId,
			criadoPor: ctx.userId,
		}),
	);
	return c.id;
}

export async function responder(entrada: {
	agentId: string;
	conversaId: string | null;
	mensagem: string;
	/** Quem a dona está encarnando no ensaio. Nulo é número desconhecido. */
	clientId?: string | null;
}): Promise<RespostaDoEnsaio> {
	const mensagem = entrada.mensagem.trim();

	/**
	 * A classificação roda **aqui também**, antes do banco.
	 *
	 * `planejarConversa` classifica de novo lá dentro, e é ela quem decide de
	 * verdade — a decisão é da função pura, não de quem a chama. Esta primeira
	 * passada serve para outra coisa: assunto travado não precisa de acervo, e
	 * ir ao acervo com uma frase que fala de emagrecimento é levar o texto
	 * sensível mais longe do que ele precisa ir. As duas dão o mesmo resultado
	 * porque a função é determinística.
	 */
	const previa = classificarAssunto(mensagem);
	const precisaDoAcervo = previa.classe !== "travado" && previa.classe !== "sensivel";

	/**
	 * O vetor da pergunta é calculado **antes** da transação, e é um só.
	 *
	 * Ele serve para as duas buscas por semelhança — os exemplos do jeito da
	 * clínica e o que esta cliente já conversou — e vetorizar é rede: dentro de
	 * uma transação, seguraria uma conexão do pool esperando um fornecedor
	 * responder. Fora dela, as duas consultas cabem na leitura que já acontece.
	 */
	const vetor = precisaDoAcervo ? await vetorDe(mensagem) : null;

	// ── 1. ler, e gravar o que a cliente disse ──────────────────────────

	const lido = await comClinica("agents.write", async (tx, ctx, loc) => {
		const agente = await lerAgenteDeConversa(tx, entrada.agentId);
		if (!agente) return null;

		const conversa =
			(entrada.conversaId ? await lerConversa(tx, entrada.conversaId) : null) ??
			(await abrirConversa(tx, {
				canal: "ensaio",
				origem: "ensaio",
				agentId: agente.id,
				clientId: entrada.clientId ?? null,
				criadoPor: ctx.userId,
			}));

		/**
		 * A tela é quem manda em quem está do outro lado.
		 *
		 * Ela pode ter trocado de cliente entre um turno e outro, e um `update`
		 * por turno é barato perto de uma conversa inteira apontando para a ficha
		 * errada — que é um erro que ninguém vê, porque a tela mostra o nome certo.
		 */
		const escolhida = entrada.clientId ?? null;
		if (conversa.clientId !== escolhida) {
			await vincularCliente(tx, conversa.id, escolhida);
			conversa.clientId = escolhida;
		}

		/**
		 * A mensagem da cliente é gravada mesmo quando a resposta não vem.
		 * Escalar é o agente não responder, não a cliente não ter escrito — e a
		 * pessoa que assumir a conversa precisa ler o que foi perguntado.
		 */
		if (mensagem !== "") {
			await gravarTurno(tx, {
				conversaId: conversa.id,
				ordinal: conversa.proximoOrdinal,
				quem: "cliente",
				texto: mensagem,
			});
		}

		return {
			tenantId: ctx.tenantId,
			fuso: loc.timezone,
			agente,
			conversa,
			mensagens: await lerMensagens(tx, conversa.id),
			promptMestre: await lerPromptMestre(tx),
			trechos: precisaDoAcervo
				? await recuperarParaTenant(
						/**
						 * Com o vetor, e não pelas palavras.
						 *
						 * A busca textual usa `plainto_tsquery`, que junta os termos com
						 * **e**: "oi! vocês abrem sábado?" vira `oi & abrem & sáb`, e a
						 * FAQ que responde exatamente isso não casa porque não tem "oi"
						 * dentro dela. Uma saudação — que é como toda cliente começa —
						 * derrubava o acervo inteiro, em silêncio, e o raio-x dizia
						 * "não achou nada" sem dizer por quê.
						 *
						 * O vetor já foi calculado para os exemplos, então isto não
						 * custa uma chamada a mais. Sem embedder configurado, `vetor` é
						 * nulo e a busca cai no texto, que é pior e continua existindo.
						 */
						portaDeBusca(tx, vetor ? { embedding: vetor } : {}),
						mensagem,
						{ agentId: agente.id, limite: 6 },
					)
				: [],
			gasto: await gastoDoMesDoAtendimento(tx, loc.timezone),
			/** Os fixos vão no pedaço estável do prompt; os parecidos, no variável. */
			exemplos: await exemplosFixos(tx, agente.id),
			parecidos: vetor ? await recuperarExemplos(tx, agente.id, vetor) : [],
			/** Só as ligadas. A desligada fica guardada e não vai ao modelo. */
			regras: await lerRegras(tx, agente.id, { somenteLigadas: true }),
			/**
			 * Só conversa **encerrada** e **daquela cliente**. A conversa em curso
			 * fica de fora porque já está na janela, com o texto original —
			 * recuperá-la mostraria a mesma coisa duas vezes, com duas redações.
			 */
			lembradas:
				vetor && conversa.clientId
					? await recuperarDaCliente(tx, conversa.clientId, vetor, { excluir: conversa.id })
					: [],
		};
	});

	/**
	 * Agente apagado noutra aba enquanto esta estava aberta. Sem conversa aberta
	 * não há id para devolver, e inventar um faria a tela guardar um ponteiro
	 * para nada.
	 */
	if (!lido) return semResposta("", previa.classe, "Este agente não existe mais.", "escalar");

	const vazio = (motivo: string, acao: "responder" | "escalar" = "escalar") =>
		semResposta(lido.conversa.id, previa.classe, motivo, acao);

	if (mensagem === "") return vazio("Nada foi escrito.");

	/**
	 * **Desligado ensaia.** `enabled` é a chave do WhatsApp, não a do pensamento:
	 * agente novo nasce desligado justamente para ser ensaiado antes de ir ao ar,
	 * e a trava que existia aqui tornava impossível o passo seguinte ao de criar.
	 * O que desligado impede é a resposta automática — e nada daqui envia nada.
	 */

	// ── 2. pensar, fora da transação ────────────────────────────────────

	const motor = await motorDeAtendimento(lido.tenantId, lido.agente.llmEngineId);
	const llm = llmDoMotor(motor);

	const portas = (modelo: string, etapa: string) =>
		portasDoAtendimento({ origem: "ensaio", modelo, etapa, gasto: lido.gasto });

	/**
	 * A janela desliza **antes** de o prompt ser montado.
	 *
	 * O resumo que vai ao modelo tem que cobrir tudo que saiu; resumir depois
	 * deixaria um turno inteiro em que o começo da conversa não está nem na
	 * janela nem no resumo — e ninguém percebe, porque a conversa continua
	 * respondendo, só que levemente errada.
	 */
	const memoria = planejarMemoria(lido.mensagens, {
		texto: lido.conversa.resumo,
		ate: lido.conversa.resumoAte,
	});

	let resumo = lido.conversa.resumo;
	const saindoDaJanela = memoria.aResumir.length > 0;
	/**
	 * Um trecho só de falas do agente não tem o que virar memória, e chamar o
	 * modelo para descobrir isso é pagar para receber o resumo de volta igual.
	 * O `ate` avança de qualquer jeito: essas falas saem da janela sem serem
	 * guardadas, que é o ponto — o que não avançaria seria um buraco, com elas
	 * fora da janela e fora do resumo ao mesmo tempo.
	 */
	const resumiu = falasQueViramMemoria(memoria.aResumir).length > 0;

	if (saindoDaJanela) {
		if (resumiu) {
			resumo = await resumir({
				tenantId: lido.tenantId,
				agente: lido.agente,
				anterior: lido.conversa.resumo,
				aResumir: memoria.aResumir,
				portas,
			});
		}
		await comClinica("agents.write", (tx) =>
			salvarResumo(tx, {
				conversaId: lido.conversa.id,
				texto: resumo,
				ate: memoria.resumirAte,
			}),
		);
	}

	/**
	 * O que esta cliente já conversou, de outras vezes.
	 *
	 * Fora da transação porque começa com uma chamada de rede ao embedder. Sem
	 * cliente escolhida não há de quem lembrar, e sem embedder configurado a
	 * conversa segue sem memória longa — pior é melhor que ausente, e é a mesma
	 * escolha que a ingestão do acervo já faz.
	 */
	/**
	 * A data vem junto e não é enfeite: fato antigo sem data é fato que o agente
	 * afirma como se fosse de hoje, e responde a quem perguntou em março como se
	 * ela tivesse acabado de escrever.
	 */
	const lembrancas: LembrancaDaCliente[] = lido.lembradas.map((l) => ({
		quando: mesEAno(l.quando),
		texto: l.texto,
	}));
	const parecidos: ExemploDeEstilo[] = lido.parecidos;

	const plano = planejarConversa({
		mensagem,
		janela: memoria.literais,
		resumo,
		promptMestre: lido.promptMestre,
		promptDoAgente: lido.agente.prompt,
		regras: lido.regras,
		guiaDeEstilo: lido.agente.guiaDeEstilo,
		exemplosFixos: lido.exemplos.map(
			(e): ExemploDeEstilo => ({ pergunta: e.pergunta, resposta: e.resposta }),
		),
		exemplosSimilares: parecidos,
		memoriaDaCliente: lembrancas,
		trechos: lido.trechos,
	});

	const comum = {
		conversaId: lido.conversa.id,
		lembrancas: lembrancas.length,
		exemplos: lido.exemplos.length + parecidos.length,
		classe: plano.assunto.classe,
		autonomia: plano.autonomia,
		trechos: lido.trechos.map((t) => ({ id: t.id, corpo: t.body })),
		literais: memoria.literais.length,
		resumidas: memoria.resumirAte,
		resumiu,
	};

	if (plano.acao === "escalar") {
		/**
		 * Escalar não gasta modelo e não grava execução: não houve execução. O
		 * que a clínica precisa ver é que o assunto parou antes, e por quê.
		 */
		return {
			...comum,
			acao: "escalar",
			texto: "",
			motivo: plano.motivo,
			barrado: false,
			problemas: [],
			tokens: 0,
			centavosDeDolar: 0,
		};
	}

	const resultado = await executarAgente(
		{
			id: lido.agente.id,
			proveniencia: "tenant",
			nome: lido.agente.nome,
			prompt: lido.agente.prompt,
			model: lido.agente.model ?? motor.model,
			tokenBudget: lido.agente.tetoDeTokens,
			/** Nenhuma. Ele conversa; não lê agenda, não lê cadastro, não marca. */
			capacidades: [],
		},
		plano.system,
		plano.mensagens,
		{ ...portas(lido.agente.model ?? motor.model, "resposta"), llm },
	);

	const tokens = resultado.uso.tokensIn + resultado.uso.tokensOut;

	if (resultado.outcome !== "ok") {
		return {
			...comum,
			acao: "responder",
			texto: "",
			motivo: resultado.motivo,
			barrado: true,
			problemas: [],
			tokens,
			centavosDeDolar: resultado.uso.costCents,
			erro: resultado.motivo,
		};
	}

	/**
	 * O guarda-corpo depois de escrito, sempre. A regra 4 não abre exceção para
	 * conversa, e o pré-filtro do começo só sabe dizer "não" — quem passou por
	 * ele enfrenta as regras de conteúdo aqui, com o texto na mão.
	 */
	const veredicto = avaliarResposta(resultado.texto);
	const barrado = veredicto.veredicto !== "pass";

	// ── 3. gravar o que a cliente veria ─────────────────────────────────

	if (!barrado) {
		await comClinica("agents.write", (tx) =>
			gravarTurno(tx, {
				conversaId: lido.conversa.id,
				/**
				 * O ordinal da cliente mais um. A resposta barrada **não** ocupa
				 * ordinal: para quem está do outro lado ela nunca existiu, e um
				 * buraco na numeração faria a janela achar que perdeu uma mensagem.
				 */
				ordinal: lido.conversa.proximoOrdinal + 1,
				quem: "agente",
				texto: resultado.texto,
			}),
		);
	}

	return {
		...comum,
		acao: "responder",
		texto: barrado ? "" : resultado.texto,
		motivo: barrado ? veredicto.motivo : plano.motivo,
		barrado,
		problemas: veredicto.problemas.map((p) => ({ regra: p.regra, motivo: p.motivo })),
		tokens,
		centavosDeDolar: resultado.uso.costCents,
	};
}

/**
 * Reescreve o resumo da conversa.
 *
 * **No motor da clínica, não no do atendimento.** Resumir é tarefa mecânica —
 * ler dez linhas e dizer o que ficou combinado — e pagar o modelo bom por isso é
 * gastar no que menos importa a metade do que se economizou escolhendo bem onde
 * gastar.
 */
async function resumir(a: {
	tenantId: string;
	agente: AgenteDeConversa;
	anterior: string;
	aResumir: readonly MensagemGravada[];
	portas: (modelo: string, etapa: string) => PortasSemModelo;
}): Promise<string> {
	const barato = await motorDaClinica(a.tenantId);

	const r = await executarAgente(
		{
			id: a.agente.id,
			proveniencia: "tenant",
			nome: a.agente.nome,
			prompt: "",
			model: barato.model,
			tokenBudget: a.agente.tetoDeTokens,
			capacidades: [],
		},
		"Você resume conversas de atendimento. Responda só com o resumo.",
		[{ role: "user", content: pedidoDeResumo(a.anterior, a.aResumir) }],
		{ ...a.portas(barato.model, "resumo"), llm: llmDoMotor(barato) },
	);

	/**
	 * Falhou? Fica o resumo antigo. Um resumo vazio no lugar de um bom apagaria
	 * o começo da conversa para sempre — o erro seria permanente, e o sintoma,
	 * um agente que esquece.
	 */
	return r.outcome === "ok" && r.texto.trim() ? r.texto.trim() : a.anterior;
}

function semResposta(
	conversaId: string,
	classe: string,
	motivo: string,
	acao: "responder" | "escalar",
): RespostaDoEnsaio {
	return {
		conversaId,
		acao,
		texto: "",
		classe,
		motivo,
		autonomia: "manual",
		barrado: false,
		problemas: [],
		trechos: [],
		literais: 0,
		resumidas: 0,
		resumiu: false,
		lembrancas: 0,
		exemplos: 0,
		tokens: 0,
		centavosDeDolar: 0,
	};
}

const MESES = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

/** "março de 2026". Dia exato não ajuda a lembrar e envelhece pior. */
function mesEAno(d: Date): string {
	return `${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

/**
 * Encerra a conversa e a deixa pronta para virar memória.
 *
 * O resumo final é escrito **aqui**, cobrindo tudo que ainda não estava
 * resumido. Sem isso, conversa curta — que nunca deslizou a janela — seria
 * encerrada sem resumo nenhum e não teria o que lembrar depois.
 *
 * A vetorização não acontece aqui: quem faz é o worker do acervo, porque
 * vetorizar é rede e quem clicou em encerrar não pode esperar por ela.
 */
export async function encerrar(agentId: string, conversaId: string): Promise<{ resumo: string }> {
	const lido = await comClinica("agents.write", async (tx, ctx) => {
		const agente = await lerAgenteDeConversa(tx, agentId);
		const conversa = await lerConversa(tx, conversaId);
		return {
			agente,
			conversa,
			mensagens: conversa ? await lerMensagens(tx, conversa.id) : [],
			tenantId: ctx.tenantId,
		};
	});

	if (!lido.agente || !lido.conversa || lido.conversa.encerradaEm) return { resumo: "" };
	const agente = lido.agente;

	const faltando = lido.mensagens.filter((m) => m.ordinal > (lido.conversa?.resumoAte ?? 0));

	let resumo = lido.conversa.resumo;
	if (falasQueViramMemoria(faltando).length > 0) {
		resumo = await resumir({
			tenantId: lido.tenantId,
			agente,
			anterior: lido.conversa.resumo,
			aResumir: faltando,
			portas: (modelo, etapa) => portasDoAtendimento({ origem: "ensaio", modelo, etapa, gasto: 0 }),
		});
	}

	const ate = lido.mensagens.at(-1)?.ordinal ?? lido.conversa.resumoAte;

	await comClinica("agents.write", async (tx) => {
		await salvarResumo(tx, { conversaId, texto: resumo, ate });
		await encerrarConversa(tx, conversaId);
	});

	revalidatePath(`/agentes/${agentId}/ensaio`);
	return { resumo };
}

/** Amarra o ensaio a uma cliente, para exercitar a memória longa dela. */
export async function escolherCliente(
	conversaId: string,
	clientId: string | null,
): Promise<boolean> {
	return comClinica("agents.write", (tx) => vincularCliente(tx, conversaId, clientId));
}

export interface RespostaDaProva {
	pergunta: string;
	prova: string;
	/** Vazio quando escala ou quando o guarda-corpo barra. */
	texto: string;
	acao: "responder" | "escalar";
	motivo: string;
	barrado: boolean;
	centavosDeDolar: number;
}

/**
 * O que a clínica traz para o prompt de um agente, lido de uma vez.
 *
 * Prova e replay leem exatamente isto, e leem **numa transação só**. Cada turno
 * abrindo a própria conexão eram cinco (na prova) ou uma dúzia (no replay)
 * transações concorrentes para ler as mesmas quatro linhas — e o pool tem
 * tamanho.
 */
interface DaClinica {
	tenantId: string;
	agente: AgenteDeConversa;
	promptMestre: string;
	exemplos: Awaited<ReturnType<typeof exemplosFixos>>;
	regras: Awaited<ReturnType<typeof lerRegras>>;
	gasto: number;
}

async function lerDaClinica(agentId: string): Promise<DaClinica | null> {
	return comClinica("agents.read", async (tx, ctx, loc) => {
		const agente = await lerAgenteDeConversa(tx, agentId);
		if (!agente) return null;
		return {
			tenantId: ctx.tenantId,
			agente,
			promptMestre: await lerPromptMestre(tx),
			exemplos: await exemplosFixos(tx, agente.id),
			regras: await lerRegras(tx, agente.id, { somenteLigadas: true }),
			gasto: await gastoDoMesDoAtendimento(tx, loc.timezone),
		};
	});
}

/** O que a pergunta de um turno recupera. Vetorizar é rede; buscar é banco. */
interface Recuperado {
	trechos: Awaited<ReturnType<typeof recuperarParaTenant>>;
	parecidos: ExemploDeEstilo[];
}

/**
 * Recupera o acervo e os exemplos de **vários** turnos, nos três tempos.
 *
 * Vetoriza tudo em paralelo, **fora** da transação, porque é rede; depois abre
 * uma transação e faz as buscas em série, porque uma transação é uma conexão e
 * `Promise.all` dentro dela não paralelizaria nada — só faria o driver
 * serializar e avisar.
 */
async function recuperarParaCada(agentId: string, perguntas: readonly string[]) {
	const vetores = await Promise.all(perguntas.map((t) => vetorDe(t)));

	return comClinica("agents.read", async (tx): Promise<Recuperado[]> => {
		const saida: Recuperado[] = [];
		for (const [i, texto] of perguntas.entries()) {
			const vetor = vetores[i];
			saida.push({
				trechos: await recuperarParaTenant(
					portaDeBusca(tx, vetor ? { embedding: vetor } : {}),
					texto,
					{ agentId, limite: 6 },
				),
				parecidos: vetor ? await recuperarExemplos(tx, agentId, vetor) : [],
			});
		}
		return saida;
	});
}

/** O que muda entre a prova e o replay: o prompt e a janela de cada turno. */
interface UmTurno {
	mensagem: string;
	janela: readonly MensagemGravada[];
}

/**
 * Roda uma lista de turnos independentes contra uma configuração.
 *
 * **Independentes** é a palavra: nenhum vê a resposta do outro, e por isso eles
 * vão juntos num `Promise.all` — a transação de leitura já fechou. Em série, a
 * prova levaria cinco vezes mais e o replay uma dúzia; ninguém apertaria duas
 * vezes.
 */
async function rodarTurnos(
	da: DaClinica,
	promptDoAgente: string,
	turnos: readonly UmTurno[],
	etapa: string,
): Promise<
	Array<{
		acao: "responder" | "escalar";
		texto: string;
		motivo: string;
		barrado: boolean;
		centavosDeDolar: number;
	}>
> {
	const motor = await motorDeAtendimento(da.tenantId, da.agente.llmEngineId);
	const llm = llmDoMotor(motor);
	const modelo = da.agente.model ?? motor.model;

	const recuperados = await recuperarParaCada(
		da.agente.id,
		turnos.map((t) => t.mensagem),
	);

	return Promise.all(
		turnos.map(async (t, i) => {
			const plano = planejarConversa({
				mensagem: t.mensagem,
				janela: t.janela,
				resumo: "",
				promptMestre: da.promptMestre,
				promptDoAgente,
				regras: da.regras,
				guiaDeEstilo: da.agente.guiaDeEstilo,
				exemplosFixos: da.exemplos.map(
					(e): ExemploDeEstilo => ({ pergunta: e.pergunta, resposta: e.resposta }),
				),
				exemplosSimilares: recuperados[i]?.parecidos ?? [],
				memoriaDaCliente: [],
				trechos: recuperados[i]?.trechos ?? [],
			});

			if (plano.acao === "escalar") {
				return {
					acao: "escalar" as const,
					texto: "",
					motivo: plano.motivo,
					barrado: false,
					centavosDeDolar: 0,
				};
			}

			const r = await executarAgente(
				{
					id: da.agente.id,
					proveniencia: "tenant",
					nome: da.agente.nome,
					prompt: promptDoAgente,
					model: modelo,
					tokenBudget: da.agente.tetoDeTokens,
					capacidades: [],
				},
				plano.system,
				plano.mensagens,
				{
					...portasDoAtendimento({ origem: "ensaio", modelo, etapa, gasto: da.gasto }),
					llm,
				},
			);

			if (r.outcome !== "ok") {
				return {
					acao: "responder" as const,
					texto: "",
					motivo: r.motivo,
					barrado: true,
					centavosDeDolar: r.uso.costCents,
				};
			}

			/**
			 * O guarda-corpo depois de escrito, sempre. A regra 4 não abre exceção
			 * para prova nem para replay — e é justamente aqui que a dona precisa
			 * ver que uma regra nova produziu uma resposta que não sai.
			 */
			const veredicto = avaliarResposta(r.texto);
			const barrado = veredicto.veredicto !== "pass";

			return {
				acao: "responder" as const,
				texto: barrado ? "" : r.texto,
				motivo: barrado ? veredicto.motivo : plano.motivo,
				barrado,
				centavosDeDolar: r.uso.costCents,
			};
		}),
	);
}

/**
 * Roda as mensagens de prova contra **o prompt que está no campo**.
 *
 * O ponto do botão é esse: o texto ainda não foi salvo. Editar o prompt hoje é
 * uma aposta — a dona muda uma frase, salva, e só descobre o efeito quando
 * alguém escrever. Aqui ela vê as cinco respostas antes de decidir se aquela
 * frase fica.
 *
 * **Não grava conversa e não vincula cliente.** Não é ensaio: é uma prova do
 * texto, e um turno solto por mensagem — sem histórico entre elas, para que cada
 * resposta seja consequência só do prompt.
 *
 * As travas continuam valendo. Dinheiro e assunto clínico escalam antes do
 * modelo, como sempre, e é justamente isso que a dona precisa ver: nenhuma
 * frase que ela escreva aqui muda aquilo. As **regras** ligadas entram, e as
 * desligadas não — a prova é da configuração de agora.
 */
export async function testarPrompt(agentId: string, prompt: string): Promise<RespostaDaProva[]> {
	const da = await lerDaClinica(agentId);
	if (!da) return [];

	const respostas = await rodarTurnos(
		da,
		prompt,
		MENSAGENS_DE_PROVA.map((m) => ({
			/** Um turno solto: a prova é do prompt, não de uma conversa. */
			mensagem: m.texto,
			janela: [{ ordinal: 1, quem: "cliente" as const, texto: m.texto }],
		})),
		"prova",
	);

	return respostas.map((r, i) => ({
		pergunta: MENSAGENS_DE_PROVA[i]?.texto ?? "",
		prova: MENSAGENS_DE_PROVA[i]?.prova ?? "",
		...r,
	}));
}

// ── o replay ──────────────────────────────────────────────────────────

/**
 * Quantos turnos o replay refaz.
 *
 * Cada turno é uma chamada ao modelo mais uma ao embedder. Uma conversa de
 * ensaio longa viraria trinta chamadas por clique, e o botão está do lado de um
 * painel feito para ser mexido muitas vezes seguidas.
 *
 * O que fica de fora é **dito na tela**. Corte silencioso lê-se como "rodou
 * tudo", e aí a dona conclui que a regra não mudou nada num trecho que ninguém
 * rodou.
 */
const MAX_TURNOS_DE_REPLAY = 8;

export interface TurnoDoReplay {
	pergunta: string;
	/** O que ele respondeu na hora. Vazio quando escalou ou foi barrado. */
	antes: string;
	depois: string;
	mudou: boolean;
	acao: "responder" | "escalar";
	motivo: string;
	barrado: boolean;
	centavosDeDolar: number;
}

export interface Replay {
	turnos: TurnoDoReplay[];
	/** Mensagens da cliente que ficaram fora do teto. Zero é o normal. */
	deFora: number;
	erro?: string;
}

/**
 * O mesmo roteiro, a configuração de agora.
 *
 * **Cada pergunta roda contra o histórico original.** É a escolha de
 * `tools/comparar`, e pelo mesmo motivo: se as respostas novas alimentassem a
 * janela, os dois lados divergiriam no segundo turno e uma diferença no oitavo
 * seria indistinguível de uma consequência do segundo. Aqui, toda diferença é
 * atribuível à regra que acabou de ser mexida.
 *
 * **Não grava conversa.** O ensaio continua exatamente como estava — o replay é
 * uma leitura, não um turno. O que ele grava é `agent_runs`: é dinheiro de
 * verdade saindo do teto do atendimento, e custo que não aparece é custo que
 * ninguém corrige.
 */
export async function reexecutar(agentId: string, conversaId: string): Promise<Replay> {
	const da = await lerDaClinica(agentId);
	if (!da) return { turnos: [], deFora: 0, erro: "Este agente não existe mais." };

	const mensagens = await comClinica("agents.read", (tx) => lerMensagens(tx, conversaId));

	/**
	 * A janela de cada turno inclui a mensagem dele, como a tela faz — ela grava
	 * o que a cliente escreveu antes de ler a conversa. Sem isso a comparação
	 * desliza um turno e continua plausível, respondendo à pergunta anterior.
	 */
	const perguntas = mensagens
		.map((m, i) => ({ m, i }))
		.filter(({ m }) => m.quem === "cliente")
		.map(({ m, i }) => ({
			mensagem: m.texto,
			janela: mensagens.slice(0, i + 1),
			/** A resposta que veio na hora: a próxima fala, se for do agente. */
			antes: mensagens[i + 1]?.quem === "agente" ? (mensagens[i + 1]?.texto ?? "") : "",
		}));

	if (perguntas.length === 0) {
		return { turnos: [], deFora: 0, erro: "Esta conversa ainda não tem nada a refazer." };
	}

	const rodados = perguntas.slice(0, MAX_TURNOS_DE_REPLAY);
	const respostas = await rodarTurnos(da, da.agente.prompt, rodados, "replay");

	return {
		deFora: perguntas.length - rodados.length,
		turnos: respostas.map((r, i) => {
			const antes = rodados[i]?.antes ?? "";
			return {
				pergunta: rodados[i]?.mensagem ?? "",
				antes,
				depois: r.texto,
				mudou: antes.trim() !== r.texto.trim(),
				...r,
			};
		}),
	};
}
