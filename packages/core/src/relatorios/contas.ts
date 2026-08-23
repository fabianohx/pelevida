/**
 * A conta ao lado de cada número do relatório.
 *
 * A regra do produto é "todo número mostra a conta", e ela não sobrevive como
 * disciplina de tela: a segunda pessoa a mexer no relatório acrescenta uma
 * coluna sem conta, e ninguém nota. Aqui a conta é o valor de retorno da mesma
 * função que calcula o número — não dá para ter um sem o outro.
 *
 * Puro, e testado. As frases são parte do produto tanto quanto os números.
 */

export interface NumeroComConta {
	valor: number;
	/** Formatado para a tela. */
	texto: string;
	/** De onde saiu, em português. Nunca vazio. */
	conta: string;
}

export function emReaisSimples(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * O líquido do período.
 *
 * Mostra bruto e desconto porque a diferença entre os dois é a pergunta que
 * sempre vem: "por que o total não bate com o que eu vendi". Vem do desconto,
 * e escondê-lo faz a clínica desconfiar do sistema em vez de olhar a política
 * de desconto dela.
 */
export function liquidoDoPeriodo(r: {
	brutoCents: number;
	descontoCents: number;
	liquidoCents: number;
}): NumeroComConta {
	return {
		valor: r.liquidoCents,
		texto: emReaisSimples(r.liquidoCents),
		conta:
			r.descontoCents === 0
				? `${emReaisSimples(r.brutoCents)} vendidos, sem desconto`
				: `${emReaisSimples(r.brutoCents)} − ${emReaisSimples(r.descontoCents)} de desconto`,
	};
}

export function ticketDoPeriodo(r: { liquidoCents: number; vendas: number }): NumeroComConta {
	if (r.vendas === 0) {
		return { valor: 0, texto: "—", conta: "Nenhuma venda no período." };
	}
	const media = Math.round(r.liquidoCents / r.vendas);
	return {
		valor: media,
		texto: emReaisSimples(media),
		conta: `${emReaisSimples(r.liquidoCents)} ÷ ${r.vendas} ${r.vendas === 1 ? "venda" : "vendas"}`,
	};
}

/**
 * Quanto um serviço rendeu, e de quantas vendas.
 *
 * O preço médio aparece junto porque "o serviço rendeu R$ 30.000" responde
 * pouco: trinta sessões a mil e cem sessões a trezentos são negócios
 * diferentes, e só o segundo número separa os dois.
 */
export function linhaDeServico(s: {
	descricao: string;
	liquidoCents: number;
	itens: number;
}): NumeroComConta {
	const medio = s.itens === 0 ? 0 : Math.round(s.liquidoCents / s.itens);
	return {
		valor: s.liquidoCents,
		texto: emReaisSimples(s.liquidoCents),
		conta: `${s.itens} ${s.itens === 1 ? "vez" : "vezes"} × ${emReaisSimples(medio)} em média`,
	};
}

/**
 * A participação de uma linha no total.
 *
 * Percentual **com o total ao lado**. Um "42%" sozinho num ranking é a métrica
 * mais fácil de citar fora de contexto: 42% de dez mil e 42% de dois milhões
 * viram a mesma frase numa reunião.
 */
export function participacao(valorCents: number, totalCents: number): NumeroComConta {
	if (totalCents === 0) {
		return { valor: 0, texto: "—", conta: "Nada no período." };
	}
	const fracao = valorCents / totalCents;
	return {
		valor: fracao,
		texto: `${(fracao * 100).toFixed(1).replace(".", ",")}%`,
		conta: `${emReaisSimples(valorCents)} de ${emReaisSimples(totalCents)}`,
	};
}

/**
 * Sessões realizadas contra sessões vendidas.
 *
 * São números diferentes e a clínica confunde os dois o tempo todo: um pacote
 * de dez vendido em janeiro é uma venda em janeiro e dez sessões espalhadas
 * pelo semestre. O relatório mostra os dois lado a lado justamente para a
 * confusão não acontecer em silêncio.
 */
export function sessoesRealizadas(s: {
	descricao: string;
	realizadas: number;
	vendidas: number;
}): NumeroComConta {
	const diferenca = s.realizadas - s.vendidas;
	return {
		valor: s.realizadas,
		texto: String(s.realizadas),
		conta:
			diferenca === 0
				? `${s.vendidas} ${s.vendidas === 1 ? "vendida" : "vendidas"} no período, todas realizadas`
				: diferenca > 0
					? `${s.vendidas} ${s.vendidas === 1 ? "vendida" : "vendidas"} no período; ${diferenca} ${
							diferenca === 1 ? "veio" : "vieram"
						} de pacote ou plano`
					: `${s.vendidas} ${s.vendidas === 1 ? "vendida" : "vendidas"} no período; ${-diferenca} ainda ${
							-diferenca === 1 ? "não foi realizada" : "não foram realizadas"
						}`,
	};
}
