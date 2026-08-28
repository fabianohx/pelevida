"use server";

import { type ConversaDoPacote, conversasDoZip, llmDoMotor } from "@pelevia/adapters";
import { comClinica } from "@pelevia/app-kit";
import {
	aindaTemDadoPessoal,
	autoresDe,
	contemTermoSensivel,
	executarAgente,
	lerTranscricao,
	limparGuia,
	lotesDeExemplos,
	MAX_BYTES_DO_PACOTE,
	MAX_EXEMPLOS_PARA_DESTILAR,
	parearDialogos,
	pedidoDeConsolidacao,
	pedidoDeObservacoes,
	SYSTEM_DO_DESTILADOR,
} from "@pelevia/core";
import {
	apagarExemplo,
	exemplosParaGuia,
	gastoDoMesDoAtendimento,
	gravarExemplos,
	lerAgenteDeConversa,
	motorDaClinica,
	nomesDeClientes,
	salvarGuiaDeEstilo,
	trocarExemplo,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { portasDoAtendimento } from "../../../../../lib/agente";

/**
 * Aprender o jeito de falar a partir de conversa de verdade.
 *
 * **O arquivo cru nunca é gravado.** Ele chega no corpo do request, é lido em
 * memória, vira par anonimizado e morre com o request. Um export de WhatsApp em
 * disco é a agenda da clínica em disco — nomes, telefones e o que cada uma
 * tratou, num arquivo que ninguém lembra que existe.
 *
 * A leitura acontece em duas etapas porque o arquivo não diz qual lado é a
 * clínica. Sem alguém escolher, o agente aprenderia a falar como a cliente, e o
 * resultado ainda seria um português razoável — ninguém notaria.
 */

export interface AutorDoArquivo {
	nome: string;
	mensagens: number;
	/** Uma frase dele, para a pessoa reconhecer quem é quem. */
	amostra: string;
}

export interface ParNaPrevia {
	pergunta: string;
	resposta: string;
	classe: string;
}

export interface Previa {
	pares: ParNaPrevia[];
	descartados: { sensivel: number; dadoPessoal: number; curtos: number };
	/** Conversas em que a atendente escolhida não apareceu. Contadas, não escondidas. */
	semAtendente: number;
	erro?: string;
}

export interface PacoteAberto {
	conversas: ConversaDoPacote[];
	erro?: string;
}

export interface GuiaProposto {
	/** O guia que o modelo escreveu. Ainda não vale nada: é proposta. */
	proposta?: string;
	/** Quantos exemplos entraram, para a tela dizer de onde saiu. */
	lidos?: number;
	/** Quantos lotes o modelo observou antes de consolidar. */
	conversas?: number;
	erro?: string;
}

export interface Resposta {
	erro?: string;
	feito?: string;
}

/**
 * Abre o `.zip` do WhatsApp e devolve só as conversas.
 *
 * O export do celular vem compactado, com as mídias dentro. Até aqui a tela
 * pedia o `.txt` de dentro — o que obriga a descompactar cada conversa à mão, e
 * é o passo que faz alguém desistir de subir vinte.
 *
 * **Só o texto atravessa.** Foto e áudio não são lidos nem devolvidos: o filtro
 * roda antes de descompactar, então eles nem viram memória no servidor. O que
 * volta ao navegador são as conversas, que dali seguem o mesmo caminho do
 * arquivo único — autores, prévia anonimizada, aprovação.
 *
 * Nada vai a disco, aqui nem em lugar nenhum. O zip morre com o request.
 */
export async function abrirPacote(form: FormData): Promise<PacoteAberto> {
	const arquivo = form.get("pacote");
	if (!(arquivo instanceof File)) return { conversas: [], erro: "Nenhum arquivo." };

	if (arquivo.size > MAX_BYTES_DO_PACOTE) {
		return {
			conversas: [],
			erro: `O arquivo tem ${Math.round(arquivo.size / 1024 / 1024)} MB. O limite é ${MAX_BYTES_DO_PACOTE / 1024 / 1024} MB — exporte sem as mídias.`,
		};
	}

	let conversas: ConversaDoPacote[];
	try {
		conversas = conversasDoZip(new Uint8Array(await arquivo.arrayBuffer()));
	} catch {
		return { conversas: [], erro: "Não consegui abrir esse arquivo. Ele é o .zip do WhatsApp?" };
	}

	if (conversas.length === 0) {
		return {
			conversas: [],
			erro: "Nenhuma conversa dentro do arquivo. O export do WhatsApp traz um .txt por conversa.",
		};
	}

	return { conversas };
}

/**
 * Quem fala no pacote inteiro, somando todas as conversas.
 *
 * A soma acontece **aqui** e não no navegador, e a diferença é uma ida à rede
 * por conversa. Antes a tela chamava esta ação uma vez por arquivo, em série:
 * vinte conversas eram vinte requisições para uma função que nem toca no banco.
 *
 * Somar também é o que faz a lista prestar. A atendente aparece em todas as
 * conversas e cada cliente em uma só, então o total põe quem responde no topo
 * sem precisar adivinhar nada.
 */
export async function lerAutores(textos: readonly string[]): Promise<AutorDoArquivo[]> {
	const total = new Map<string, AutorDoArquivo>();

	for (const texto of textos) {
		const linhas = lerTranscricao(texto);
		for (const a of autoresDe(linhas)) {
			const antes = total.get(a.nome);
			total.set(a.nome, {
				nome: a.nome,
				mensagens: (antes?.mensagens ?? 0) + a.mensagens,
				amostra: antes?.amostra || linhas.find((l) => l.autor === a.nome)?.texto.slice(0, 80) || "",
			});
		}
	}

	return [...total.values()].sort((a, b) => b.mensagens - a.mensagens).slice(0, 8);
}

/**
 * A prévia, já anonimizada.
 *
 * Ela existe para ser **conferida antes de gravar**: a dona precisa ver que o
 * telefone virou marcador para confiar no resto. Uma importação que grava
 * primeiro e mostra depois pede confiança que ela ainda não tem motivo para dar.
 */
export async function gerarPrevia(
	conversas: readonly ConversaDoPacote[],
	autorDaClinica: string,
): Promise<Previa> {
	if (!autorDaClinica) {
		return {
			pares: [],
			descartados: { sensivel: 0, dadoPessoal: 0, curtos: 0 },
			semAtendente: 0,
			erro: "Escolha quem é a clínica no arquivo.",
		};
	}

	/**
	 * Os nomes das clientes são lidos **uma vez** para o pacote inteiro.
	 *
	 * Eles não dependem da conversa — é sempre a lista da clínica —, e ler por
	 * conversa abria até vinte transações idênticas por clique. Ler uma vez e
	 * passar adiante não é só mais barato: mandar essa lista ao navegador para
	 * o cliente reusá-la seria entregar o nome de todas as clientes a quem
	 * abrisse o console.
	 */
	const nomes = await comClinica("corpus.read", (tx) => nomesDeClientes(tx));

	const pares: ParNaPrevia[] = [];
	const descartados = { sensivel: 0, dadoPessoal: 0, curtos: 0 };
	let semAtendente = 0;

	for (const c of conversas) {
		const r = parearDialogos(lerTranscricao(c.texto), {
			autorDaClinica,
			nomesDeClientes: nomes,
		});

		/**
		 * Conversa em que a atendente escolhida não aparece é contada, não
		 * escondida: ela existe — um grupo, uma conversa pessoal que entrou no zip
		 * por engano — e sumir com ela em silêncio faria a dona procurar pares que
		 * nunca existiram.
		 */
		if (r.pares.length === 0) {
			semAtendente++;
			continue;
		}

		pares.push(
			...r.pares.map((p) => ({ pergunta: p.pergunta, resposta: p.resposta, classe: p.classe })),
		);
		descartados.sensivel += r.descartados.sensivel;
		descartados.dadoPessoal += r.descartados.dadoPessoal;
		descartados.curtos += r.descartados.curtos;
	}

	return { pares, descartados, semAtendente };
}

/** Grava o que a pessoa aprovou na prévia. */
export async function importar(agentId: string, pares: ParNaPrevia[]): Promise<Resposta> {
	if (pares.length === 0) return { erro: "Nada para importar." };

	/**
	 * Conferido de novo, aqui, e não é desconfiança da prévia.
	 *
	 * `gerarPrevia` já anonimiza e descarta o que tem assunto sensível ou dado
	 * pessoal remanescente. Só que entre uma coisa e outra existe uma **fronteira
	 * de rede**: estes pares voltam do navegador, e o que volta do navegador é
	 * entrada, não resultado. A tela é a única coisa segurando o invariante, e
	 * tela não segura nada.
	 *
	 * São as mesmas funções puras da prévia — não um segundo critério, o mesmo
	 * critério aplicado onde ele de fato vale: no caminho de escrita.
	 */
	const limpos = pares.filter(
		(p) =>
			!contemTermoSensivel(`${p.pergunta} ${p.resposta}`) &&
			!aindaTemDadoPessoal(`${p.pergunta} ${p.resposta}`),
	);

	if (limpos.length === 0) {
		return { erro: "Nada entrou: os pares tinham dado pessoal ou assunto sensível." };
	}

	const n = await comClinica("corpus.write", (tx) =>
		gravarExemplos(
			tx,
			limpos.map((p) => ({
				/** Camada privada deste agente. Os da clínica ficam com `agent_id` nulo. */
				agentId,
				pergunta: p.pergunta,
				resposta: p.resposta,
				classe: p.classe,
				origem: "import" as const,
			})),
		),
	);

	/** A contagem de exemplos aparece no trilho, ao lado da seção. */
	revalidatePath(`/agentes/${agentId}`, "layout");
	return { feito: `${n} ${n === 1 ? "exemplo importado" : "exemplos importados"}.` };
}

export async function alternar(
	agentId: string,
	id: string,
	campo: "aprovado" | "fixado",
	valor: boolean,
): Promise<void> {
	await comClinica("corpus.write", (tx) => trocarExemplo(tx, id, { [campo]: valor }));
	/** A contagem de exemplos aparece no trilho, ao lado da seção. */
	revalidatePath(`/agentes/${agentId}`, "layout");
}

export async function remover(agentId: string, id: string): Promise<void> {
	await comClinica("corpus.write", (tx) => apagarExemplo(tx, id));
	revalidatePath(`/agentes/${agentId}`, "layout");
}

/**
 * Destila o guia a partir de **todos** os exemplos aprovados, em dois tempos.
 *
 * Antes ele lia trinta e escrevia o guia. Trinta serve para uma conversa e não
 * serve para vinte: os exemplos de vinte conversas não cabem num prompt, e
 * cortar nos trinta primeiros descreveria a conversa mais antiga em vez da
 * atendente.
 *
 * Agora cada lote de trinta vira um punhado de observações, e um segundo passo
 * lê todas e escreve o guia. **Observar é leitura; consolidar é julgamento** —
 * mas os dois rodam no motor barato, e a conta fecha: com o luna, vinte
 * conversas custam menos de um centavo de dólar.
 *
 * **Ele não salva.** Devolve a proposta para a tela, que a mostra num campo
 * editável — a curadoria acontece antes de o guia valer, não depois. Salvar
 * direto fazia o botão sobrescrever, sem aviso, um guia que a dona tinha
 * corrigido à mão.
 */
export async function gerarGuia(agentId: string): Promise<GuiaProposto> {
	const lido = await comClinica("agents.read", async (tx, ctx, loc) => ({
		tenantId: ctx.tenantId,
		agente: await lerAgenteDeConversa(tx, agentId),
		exemplos: await exemplosParaGuia(tx, agentId, MAX_EXEMPLOS_PARA_DESTILAR),
		gasto: await gastoDoMesDoAtendimento(tx, loc.timezone),
	}));

	if (!lido.agente) return { erro: "Este agente não existe mais." };
	const agente = lido.agente;

	if (lido.exemplos.length === 0) {
		return { erro: "Importe alguma conversa antes: o guia sai dos exemplos, não do nada." };
	}

	const motor = await motorDaClinica(lido.tenantId);
	const lotes = lotesDeExemplos(lido.exemplos);

	const chamar = (pedido: string, etapa: string) =>
		executarAgente(
			{
				id: agente.id,
				proveniencia: "tenant",
				nome: agente.nome,
				prompt: "",
				model: motor.model,
				tokenBudget: agente.tetoDeTokens,
				capacidades: [],
			},
			SYSTEM_DO_DESTILADOR,
			[{ role: "user", content: pedido }],
			{
				...portasDoAtendimento({
					origem: "estilo",
					modelo: motor.model,
					etapa,
					gasto: lido.gasto,
				}),
				llm: llmDoMotor(motor),
			},
		);

	/**
	 * Os lotes são independentes e vão juntos. Não há transação aberta aqui — a
	 * leitura já fechou —, então `Promise.all` de fato paraleliza; o mesmo dentro
	 * de `withTenant` seria uma conexão sozinha serializando tudo.
	 */
	const observados = await Promise.all(
		lotes.map((lote, i) => chamar(pedidoDeObservacoes(lote), `observacao-${i + 1}`)),
	);

	const observacoes = observados
		.filter((r) => r.outcome === "ok" && r.texto.trim())
		.map((r) => r.texto.trim());

	if (observacoes.length === 0) {
		return { erro: observados[0]?.motivo || "O modelo não conseguiu ler os exemplos." };
	}

	const consolidado = await chamar(pedidoDeConsolidacao(observacoes), "guia");

	if (consolidado.outcome !== "ok" || !consolidado.texto.trim()) {
		return { erro: consolidado.motivo || "O modelo não devolveu um guia." };
	}

	return {
		proposta: limparGuia(consolidado.texto),
		lidos: lido.exemplos.length,
		conversas: observacoes.length,
	};
}

/** A clínica reescrevendo o guia na mão. É o caminho normal depois do primeiro. */
export async function salvarGuia(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const agentId = String(form.get("agentId") ?? "");
	const guia = String(form.get("guia") ?? "");

	await comClinica("agents.write", (tx) => salvarGuiaDeEstilo(tx, agentId, limparGuia(guia)));

	/** O guia não aparece no trilho; só nesta tela. */
	revalidatePath(`/agentes/${agentId}/jeito-de-falar`);
	return { feito: "Salvo." };
}
