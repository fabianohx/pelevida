/**
 * O que da conversa vai ao modelo, e o que vira resumo.
 *
 * Uma conversa de WhatsApp não termina: ela para e recomeça semanas depois. Sem
 * teto, o prompt cresce para sempre e o custo com ele; com teto de turnos, o
 * corte é cego — doze turnos não sabe se está cortando um "ok" ou três
 * parágrafos. O teto aqui é de **token**, e o que sai da janela é resumido antes
 * de sumir.
 *
 * A função é pura: sem relógio, sem rede, sem banco. Ela decide; quem grava e
 * quem chama o modelo são outros.
 */

export type QuemFalou = "cliente" | "agente" | "humano";

export interface MensagemGravada {
	/** Posição na conversa, a partir de 1. Ordem é o que a conversa é. */
	ordinal: number;
	quem: QuemFalou;
	texto: string;
}

export interface ResumoDaConversa {
	texto: string;
	/** O resumo cobre tudo até este ordinal, inclusive. Zero é "não cobre nada". */
	ate: number;
}

export const RESUMO_VAZIO: ResumoDaConversa = { texto: "", ate: 0 };

/**
 * Quatro caracteres por token.
 *
 * É estimativa, e de propósito: contar de verdade exigiria o tokenizador do
 * fornecedor dentro de `packages/core`, que não pode importar nada de rede nem
 * de SDK. A estimativa erra para mais em português — palavra acentuada gasta
 * mais token — e errar para mais aqui é a direção segura: sobra contexto, não
 * falta.
 */
export const CHARS_POR_TOKEN = 4;

export function tokensAproximados(texto: string): number {
	return Math.ceil(texto.length / CHARS_POR_TOKEN);
}

/**
 * Dois números, e a distância entre eles é o ponto.
 *
 * A janela só desliza quando passa do **teto**, e quando desliza sobra o
 * **alvo**. Um número só faria o resumo ser reescrito a cada mensagem nova
 * depois que a conversa enchesse — uma chamada de modelo por turno, para sempre,
 * pelo resto da conversa. Com a folga entre os dois, resumir acontece de vez em
 * quando e a janela respira entre uma vez e outra.
 */
export const TETO_DA_JANELA = 5_000;
export const ALVO_DA_JANELA = 3_000;

/**
 * Quão parecida uma conversa antiga precisa ser para voltar.
 *
 * Sem piso, `order by ... limit 3` sempre devolve três: a busca ordena, ela não
 * julga. Uma cliente escrevendo "oi, tudo bem?" — que não se parece com nada —
 * recebia as três conversas mais recentes dela mesmo assim, e o agente abria o
 * papo recitando o que ela tinha pedido meses atrás. Quem escreve "oi" não
 * perguntou nada ainda.
 *
 * O valor é do `text-embedding-3-small` com distância de cosseno, onde texto sem
 * relação fica perto de zero e texto sobre o mesmo assunto passa de 0,4 com
 * folga. Errar para cima aqui é a direção segura: o custo de não lembrar é ela
 * repetir uma frase; o de lembrar errado é o agente afirmar coisa que ninguém
 * disse.
 */
export const LIMIAR_DA_LEMBRANCA = 0.35;

/**
 * As falas que o resumo tem o direito de guardar.
 *
 * O resumo é memória permanente: ele volta em toda conversa futura desta
 * cliente, e volta com a autoridade de um registro. Por isso o que entra nele
 * não pode ser instrução — tem que ser o material.
 *
 * O agente fica de fora, e não é desconfiança dele: é que **ele não tem como
 * saber nada**. Sem agenda, sem cadastro, sem acervo preenchido, tudo que ele
 * afirma é reformulação do que a cliente disse, um "isso é com a recepção", ou
 * invenção. Nenhum dos três merece virar registro — e o terceiro, gravado como
 * fato, é o defeito que se propaga: numa noite de ensaio ele inventou um
 * horário de sábado, o resumo anotou "foi confirmado que a clínica abre aos
 * sábados", e a invenção passou a voltar sozinha em toda conversa dela.
 *
 * A pessoa (`humano`) fica: quando a recepção assume a conversa, quem fala é
 * alguém que de fato sabe.
 *
 * O preço é real e está aceito: sem as perguntas do agente, um "sábado" solto
 * perde a pergunta que o motivou. Vale menos que um fato falso permanente.
 */
export function falasQueViramMemoria(mensagens: readonly MensagemGravada[]): MensagemGravada[] {
	return mensagens.filter((m) => m.quem !== "agente");
}

export interface PlanoDeMemoria {
	/** Vão literais ao modelo, em ordem. */
	literais: MensagemGravada[];
	/**
	 * Saíram da janela e ainda não estão no resumo. Vazio quando não precisa
	 * deslizar — que é o caso comum e o barato.
	 */
	aResumir: MensagemGravada[];
	/** Até onde o resumo passará a cobrir. Igual ao atual quando nada sai. */
	resumirAte: number;
}

/**
 * Decide o que fica literal e o que precisa virar resumo.
 *
 * Mensagem já coberta pelo resumo **nunca volta** a ser literal: ela já foi
 * contada uma vez, e trazê-la de volta faria o modelo ler o mesmo fato duas
 * vezes, com duas redações diferentes.
 */
export function planejarMemoria(
	mensagens: readonly MensagemGravada[],
	resumo: ResumoDaConversa = RESUMO_VAZIO,
): PlanoDeMemoria {
	const naoCobertas = mensagens
		.filter((m) => m.ordinal > resumo.ate)
		.sort((a, b) => a.ordinal - b.ordinal);

	const total = naoCobertas.reduce((s, m) => s + tokensAproximados(m.texto), 0);
	if (total <= TETO_DA_JANELA) {
		return { literais: naoCobertas, aResumir: [], resumirAte: resumo.ate };
	}

	/**
	 * De trás para frente: o fim da conversa é o que importa responder. A última
	 * mensagem entra mesmo que sozinha estoure o alvo — sem ela não há o que
	 * responder, e um prompt sem a pergunta é pior que um prompt caro.
	 */
	const literais: MensagemGravada[] = [];
	let gasto = 0;
	for (let i = naoCobertas.length - 1; i >= 0; i--) {
		const m = naoCobertas[i] as MensagemGravada;
		const custo = tokensAproximados(m.texto);
		if (literais.length > 0 && gasto + custo > ALVO_DA_JANELA) break;
		literais.unshift(m);
		gasto += custo;
	}

	const aResumir = naoCobertas.slice(0, naoCobertas.length - literais.length);

	return {
		literais,
		aResumir,
		/**
		 * O ordinal da última que sai, e não o da primeira que fica: entre as
		 * duas não pode haver buraco. Um resumo que cobre até 9 com a janela
		 * começando em 11 perde a mensagem 10 para sempre, e ninguém nota — a
		 * conversa só fica levemente errada.
		 */
		resumirAte: aResumir.at(-1)?.ordinal ?? resumo.ate,
	};
}

/**
 * O que o modelo recebe para escrever o resumo novo.
 *
 * Recebe o resumo anterior junto: o novo **substitui** o antigo e precisa
 * carregar o que ele dizia. Resumo que só fala do pedaço novo faz a conversa
 * esquecer em camadas — o começo some primeiro, que é justamente onde a cliente
 * disse o que queria.
 */
export function pedidoDeResumo(anterior: string, aResumir: readonly MensagemGravada[]): string {
	/**
	 * O filtro é aqui, e não em quem chama, porque é o único ponto por onde a
	 * conversa vira memória permanente. Instruir o modelo a "não guardar o que o
	 * atendimento afirmou" seria pedir; tirar as falas do material é impedir.
	 */
	const linhas = falasQueViramMemoria(aResumir)
		.map((m) => `${rotulo(m.quem)}: ${m.texto}`)
		.join("\n");

	const cabeca = anterior.trim()
		? `Resumo até agora:\n${anterior.trim()}\n\nO que aconteceu depois:`
		: "Trecho de uma conversa de atendimento:";

	return `${cabeca}\n${linhas}\n\nEscreva o resumo atualizado da conversa inteira, em até 6 linhas.
Guarde o que a cliente pediu, o que ficou combinado e o que ficou pendente.
Não invente nada que não esteja acima. Não escreva saudação nem comentário.`;
}

function rotulo(quem: QuemFalou): string {
	if (quem === "cliente") return "Cliente";
	return quem === "agente" ? "Atendimento" : "Recepção";
}
