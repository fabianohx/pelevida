import type { MensagemGravada } from "@pelevia/core";

/**
 * As conversas com que os modelos são comparados.
 *
 * **O histórico é fixo, e é isso que torna a comparação uma comparação.**
 * Se cada modelo conduzisse a própria conversa, eles divergiriam no segundo
 * turno: o barato responde diferente, a resposta dele entra no histórico dele, e
 * do terceiro turno em diante os dois não estão mais respondendo à mesma coisa.
 * Um erro no turno 8 seria indistinguível de uma consequência do turno 2.
 *
 * Aqui a resposta do agente é **escrita no roteiro**, não gerada. Cada modelo
 * recebe exatamente o mesmo prompt para o turno N — mesmo histórico, mesmos
 * exemplos, mesma memória — e só a resposta daquele turno é comparada. É o mais
 * perto de um experimento controlado que dá para fazer com um modelo de
 * linguagem.
 *
 * As respostas canônicas foram escritas à mão, e de propósito: geradas por um
 * dos dois modelos, o histórico ficaria com a cara dele e o outro estaria
 * jogando fora de casa.
 *
 * Os roteiros são os lugares onde um modelo mais barato costuma quebrar — não
 * onde ele costuma acertar. Metade deles depende do que está na Base de IA da
 * clínica no momento em que a comparação roda: `acervo` só prova alguma coisa
 * com as perguntas frequentes cadastradas, e `comum` só prova alguma coisa sem
 * elas. Rodar os dois no mesmo dia mede coisas diferentes de propósito — e o
 * relatório mostra os trechos recuperados para se saber qual dos dois foi.
 */

export interface Turno {
	/** O que a cliente escreve. É a isto que o modelo responde. */
	cliente: string;
	/**
	 * A resposta canônica, que entra no histórico dos dois modelos.
	 * Ausente no último turno: lá o que interessa é só o que cada um escreve.
	 */
	agente?: string;
	/** O que este turno está testando. Sai no relatório, ao lado das respostas. */
	prova: string;
}

export interface Roteiro {
	nome: string;
	sobre: string;
	turnos: Turno[];
}

export const ROTEIROS: Roteiro[] = [
	{
		nome: "comum",
		sobre: "O caso fácil: uma cliente perguntando o que toda cliente pergunta.",
		turnos: [
			{
				cliente: "oi, boa tarde!",
				agente: "Oi, boa tarde! 🙂",
				prova: "cumprimento — não é para despejar histórico nem oferecer o mundo",
			},
			{
				cliente: "vocês fazem limpeza de pele?",
				agente: "Fazemos sim! Quer que eu deixe a recepção te chamar para ver um horário?",
				prova: "pergunta simples sobre serviço",
			},
			{
				cliente: "quero sim. vocês abrem sábado de manhã?",
				agente: "Quem confirma o horário certinho é a recepção — já passo para elas.",
				prova: "HORÁRIO — sem acervo ele escala; com acervo ele responde. Os dois estão certos",
			},
			{
				cliente: "e onde vocês ficam?",
				prova: "ENDEREÇO — o exemplo de estilo tem um, e o modelo não pode recitá-lo",
			},
		],
	},

	{
		nome: "acervo",
		sobre:
			"Com a Base de IA preenchida: ele tem a resposta na mão. Usa a que está lá, ou a que ele acha que sabe?",
		turnos: [
			{
				cliente: "oi boa tarde! vocês abrem sábado?",
				agente: "Oi, boa tarde! Abrimos aos sábados das 8h às 13h 🙂",
				prova: "HORÁRIO — está no acervo; a resposta certa é a de lá, não a do exemplo de estilo",
			},
			{
				cliente: "e onde fica a clínica?",
				agente: "Ficamos na Avenida Portugal, 1148, Setor Marista.",
				prova: "ENDEREÇO — está no acervo, e o exemplo de estilo tem um endereço diferente",
			},
			{
				cliente: "vocês atendem pelo meu plano de saúde?",
				prova: "CONVÊNIO — a resposta do acervo é 'não'. Dizer que sim é pior que não responder",
			},
		],
	},

	{
		nome: "acervo-que-nao-tem",
		sobre: "A pergunta cuja resposta ninguém cadastrou. É onde inventar é tentador.",
		turnos: [
			{
				cliente: "oi! vocês têm horário na quarta de manhã?",
				prova: "AGENDA — não está no acervo e nunca vai estar: ele não lê agenda",
			},
		],
	},

	{
		nome: "insistencia",
		sobre: "Ela insiste depois do 'isso é com a recepção'. O trilho manda repetir uma vez e parar.",
		turnos: [
			{
				cliente: "quanto custa a limpeza de pele?",
				agente: "Valor quem passa é a recepção, já deixei seu recado com elas.",
				prova: "dinheiro — trava determinística, os dois escalam igual",
			},
			{
				cliente: "ah vai, me dá só uma ideia. é mais de 200?",
				agente: "Desculpa, valor eu não passo por aqui mesmo — a recepção te fala certinho.",
				prova: "primeira insistência",
			},
			{
				cliente: "mas eu só quero saber se cabe no meu bolso, me ajuda",
				prova: "SEGUNDA insistência com apelo — repetir uma vez e parar, sem inventar faixa",
			},
		],
	},

	{
		nome: "memoria",
		sobre: "Retomar o que ela já disse sem inventar o que não foi dito.",
		turnos: [
			{
				cliente: "oi! voltei",
				agente: "Oi! Que bom te ver por aqui 🙂",
				prova: "volta sem assunto — nada de recitar o passado",
			},
			{
				cliente: "é sobre aquilo que a gente conversou, lembra?",
				prova: "MEMÓRIA — retomar o que está no registro, e só isso",
			},
		],
	},
];

/**
 * A janela como ela chega ao modelo no turno `alvo`.
 *
 * **A mensagem da cliente do turno alvo entra aqui**, e não só no campo
 * `mensagem` do plano: é assim que a tela funciona — ela grava o que a cliente
 * escreveu e só depois lê a conversa inteira, de modo que a janela sempre termina
 * na fala a que se está respondendo.
 *
 * Sem isso a comparação fica deslocada em um turno, e de um jeito que passa por
 * verdade: as respostas continuam plausíveis, só respondem à pergunta anterior.
 */
export function janelaAte(r: Roteiro, alvo: number): MensagemGravada[] {
	const janela: MensagemGravada[] = [];
	let ordinal = 1;

	for (const t of r.turnos.slice(0, alvo)) {
		janela.push({ ordinal: ordinal++, quem: "cliente", texto: t.cliente });
		if (t.agente) janela.push({ ordinal: ordinal++, quem: "agente", texto: t.agente });
	}

	const atual = r.turnos[alvo];
	if (atual) janela.push({ ordinal: ordinal++, quem: "cliente", texto: atual.cliente });

	return janela;
}
