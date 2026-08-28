/**
 * O que fazer e o que não fazer, escrito pela clínica.
 *
 * O agente já tinha um campo de texto livre — "o que este agente faz" — e ele
 * continua. Isto é outra coisa: uma **lista**, em que cada linha liga e desliga
 * sozinha.
 *
 * A diferença não é de arrumação. É a mesma razão pela qual a evidência do card
 * do Radar é par e não parágrafo: o que se liga e desliga sozinho pode ser
 * comparado. Desligar um "nunca" e mandar a mesma pergunta responde uma coisa
 * que editar um parágrafo nunca responde — qual frase, exatamente, produziu
 * aquela resposta.
 *
 * **Regra não concede nada** (regra 10). Autonomia é da plataforma, por tipo de
 * mensagem; `planejarConversa` a tira de `classificarAssunto`, que não lê uma
 * linha deste arquivo. "Sempre envie sem perguntar" é texto dentro de um prompt
 * que os `TRILHOS_DA_PLATAFORMA` já contradisseram, porque eles entram depois.
 */

export type EspecieDeRegra = "do" | "dont";

export interface RegraDoAgente {
	tipo: EspecieDeRegra;
	texto: string;
}

/**
 * O teto da lista, e ele é de custo.
 *
 * As regras moram no **prefixo estável** do prompt, que é servido do cache — e
 * nos modelos 5.6 gravar cache é pago. Uma lista sem teto vira um prompt inteiro
 * que toda mensagem carrega. Trinta linhas de duzentos caracteres dão cerca de
 * mil e quinhentos tokens; acima disso a dona está escrevendo o prompt de novo,
 * em outro campo.
 */
export const MAX_REGRAS_DO_AGENTE = 30;

/** Uma regra é uma frase. O que não cabe numa frase é o prompt livre. */
export const MAX_CHARS_DA_REGRA = 200;

/** Em português: a mensagem vai direto para a tela de quem escreveu a regra. */
export class RegraInvalidaError extends Error {
	constructor(motivo: string) {
		super(motivo);
		this.name = "RegraInvalidaError";
	}
}

/**
 * Valida antes de gravar. Lança, em vez de cortar em silêncio: uma regra
 * truncada continua parecendo uma regra na tela, e vira meia instrução no
 * prompt.
 */
export function validarRegra(texto: string, quantasJaExistem: number): string {
	const limpo = texto.trim();
	if (limpo.length === 0) {
		throw new RegraInvalidaError("Escreva a regra antes de acrescentar.");
	}
	if (limpo.length > MAX_CHARS_DA_REGRA) {
		throw new RegraInvalidaError(
			`Uma regra tem no máximo ${MAX_CHARS_DA_REGRA} caracteres. O resto é o prompt.`,
		);
	}
	if (quantasJaExistem >= MAX_REGRAS_DO_AGENTE) {
		throw new RegraInvalidaError(
			`Este agente já tem ${MAX_REGRAS_DO_AGENTE} regras. Desligue uma para acrescentar.`,
		);
	}
	return limpo;
}

/**
 * A lista como o modelo a vê.
 *
 * Duas listas rotuladas, e não uma com prefixo por linha. "Sempre" e "Nunca" no
 * cabeçalho é o que faz o modelo tratar o grupo inteiro como uma coisa só; um
 * `- não: …` no meio de uma lista de `- sim: …` é a linha que ele lê torto.
 *
 * Vazio devolve vazio, e `montarPrompt` some com o bloco. Um cabeçalho
 * "O que fazer e o que não fazer" seguido de nada é uma instrução vazia, e
 * instrução vazia o modelo preenche sozinho.
 */
export function textoDasRegras(regras: readonly RegraDoAgente[]): string {
	const partes: string[] = [];

	for (const [especie, titulo] of [
		["do", "Sempre:"],
		["dont", "Nunca:"],
	] as const) {
		const linhas = regras.filter((r) => r.tipo === especie).map((r) => `- ${r.texto.trim()}`);

		if (linhas.length > 0) partes.push([titulo, ...linhas].join("\n"));
	}

	return partes.join("\n\n");
}
