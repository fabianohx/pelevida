import { contemTermoSensivel, termosSensiveisEm } from "../privacy/terms";

/**
 * De que a cliente está falando — decidido **antes** de o modelo ver a frase.
 *
 * A classificação é determinística, no molde de `atalho/intencoes.ts`: padrões
 * fixos em código, não um modelo julgando se pode responder a si mesmo. Um
 * prompt de clínica não alarga esta lista porque ela não é lida por nenhum
 * modelo.
 *
 * Ela roda antes da chamada por dois motivos, e o segundo é o barato:
 *
 * 1. **Regra 5.** Frase com termo sensível não entra em prompt nenhum.
 * 2. Compor para bloquear depois é pagar token para produzir nada — a mesma
 *    lição que o pré-filtro do guarda-corpo aprendeu na primeira noite de
 *    verdade.
 *
 * O que a lista fechada decide é o que **não** pode: dinheiro, resultado
 * clínico, reclamação e assunto sensível. O resto conversa, e é o guarda-corpo
 * da saída que julga o texto — ao contrário do atalho conversacional, onde a
 * lista é de permissões porque lá o modelo dispara ação. Aqui ele só escreve, e
 * uma lista de permissões faria o agente calar em quase tudo que uma cliente
 * pergunta de verdade.
 */

export type ClasseDoAssunto = "sensivel" | "travado" | "seguro" | "desconhecido";

/** Por que está travado. Vai para o cartão de quem vai responder. */
export type MotivoTravado = "dinheiro" | "clinico" | "reclamacao";

export interface Assunto {
	classe: ClasseDoAssunto;
	travado: MotivoTravado | null;
	/** Em português, sem jargão. É o que a tela mostra. */
	motivo: string;
}

/**
 * Reclamação primeiro, e antes de dinheiro de propósito.
 *
 * "Quero meu dinheiro de volta" é as duas coisas, e tratá-la como dinheiro
 * mandaria para a recepção um pedido de reembolso em vez de uma pessoa
 * insatisfeita — que é o que ela é.
 */
const RECLAMACAO =
	/\b(reclama\w*|reclamar|processo|processar|procon|advogad\w*|p[ée]ssim\w*|horr[íi]vel|absurdo|indigna\w*|n[ãa]o gostei|insatisfeit\w*|decepcion\w*|dinheiro de volta|reembols\w*|estorn\w*|estrag\w*|piorou|queimou|manchou|arruin\w*)\b/i;

const DINHEIRO =
	/\b(quanto custa|quanto fica|quanto sai|qual o valor|qual valor|qual o pre[çc]o|pre[çc]o|valores|or[çc]amento|parcel\w*|desconto\w*|promo[çc][ãa]o|cupom|pagamento|pagar|cart[ãa]o de cr[ée]dito|pix|boleto|cobran[çc]\w*|fatura|mensalidade|assinatura|plano de \d)\b/i;

/**
 * Resultado clínico, e a pergunta que parece inofensiva.
 *
 * "Posso fazer?" é a mais comum e a mais perigosa: quem pergunta está pedindo
 * uma avaliação de caso, e a resposta certa é sempre de uma pessoa com o
 * prontuário na frente.
 *
 * Pedir garantia entra aqui, e não é detalhe: a Resolução CFM 2.336/2023 proíbe
 * prometer resultado, e "você me garante?" é um convite para exatamente isso.
 * O guarda-corpo barraria a resposta depois de escrita — mas barrar é o agente
 * ficar mudo na pergunta mais importante da conversa, e expectativa quem
 * responde é gente.
 */
const CLINICO =
	/\b(d[óo]i|d[óo]em|doer|dor|anestesi\w*|efeito colateral|efeitos colaterais|contraindica\w*|contra-?indica\w*|posso fazer|pode fazer|posso usar|gr[áa]vida|gestante|amamenta\w*|rem[ée]dio\w*|medicament\w*|al[ée]rgi\w*|antibi[óo]tic\w*|anticoagul\w*|inchar|inchou|incha[çc]\w*|hematoma\w*|cicatriz\w*|infec[çc]\w*|quantas sess[õo]es|vai funcionar|vai resolver|resolve (o )?meu|no meu caso|serve pra mim|serve para mim|resultado|garant\w*|promet\w*)\b/i;

/**
 * O que a recepção responde vinte vezes por dia sem consultar ninguém.
 *
 * Horário, lugar, e o que a clínica já escreveu no acervo sobre um
 * procedimento. É esta a lista que, na fase 2, sai sozinha no WhatsApp.
 */
const SEGURO =
	/\b(que horas|hor[áa]rio\w*|abre|abrem|fecha|fecham|aberto|funciona\w*|expediente|s[áa]bado|domingo|feriado|onde fica|onde voc[êe]s|endere[çc]o|localiza\w*|como chego|como chegar|estacionamento|ponto de refer[êe]ncia|marcar|remarcar|agendar|desmarcar|cancelar|vaga\w*|disponibilidade|tem hor[áa]rio|o que [ée]|como funciona|como [ée] feito|quanto tempo (dura|leva)|preciso levar|posso ir|antes da sess[ãa]o|depois da sess[ãa]o|estou indo|cheguei|atrasad\w*)\b/i;

/**
 * Classifica a frase da cliente.
 *
 * Sensível primeiro, e sozinho: qualquer resposta útil a "vocês fazem
 * criomodelagem?" repetiria a palavra, e o guarda-corpo da saída barraria o
 * texto depois de ele ter sido escrito. Escalar antes é a mesma decisão, de
 * graça.
 */
export function classificarAssunto(texto: string): Assunto {
	if (contemTermoSensivel(texto)) {
		const termos = termosSensiveisEm(texto);
		return {
			classe: "sensivel",
			travado: null,
			motivo:
				`A cliente citou um assunto que não vai por mensagem automática (${termos[0]?.toLowerCase()}). ` +
				"Quem responde é uma pessoa.",
		};
	}

	if (RECLAMACAO.test(texto)) {
		return {
			classe: "travado",
			travado: "reclamacao",
			motivo: "Parece reclamação. Reclamação é sempre respondida por uma pessoa.",
		};
	}

	if (DINHEIRO.test(texto)) {
		return {
			classe: "travado",
			travado: "dinheiro",
			motivo: "A cliente perguntou sobre valor ou pagamento. Dinheiro é sempre de uma pessoa.",
		};
	}

	if (CLINICO.test(texto)) {
		return {
			classe: "travado",
			travado: "clinico",
			motivo:
				"A pergunta é sobre o caso dela — dor, efeito, indicação ou resultado. " +
				"Isso é avaliação clínica, e é de uma pessoa.",
		};
	}

	if (SEGURO.test(texto)) {
		return {
			classe: "seguro",
			travado: null,
			motivo: "Horário, lugar ou informação que a clínica já escreveu no acervo.",
		};
	}

	return {
		classe: "desconhecido",
		travado: null,
		motivo: "Não é um assunto travado, mas também não é um dos que saem sozinhos.",
	};
}
