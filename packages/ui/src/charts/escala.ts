/**
 * A escala, e a decisão que ela carrega.
 *
 * Um gráfico de barras **começa no zero**. Cortar o eixo dobra visualmente uma
 * diferença de 3%, e a clínica decide preço em cima dessa impressão. Não há
 * parâmetro para cortar: a função não aceita mínimo.
 */

export interface Escala {
	maximo: number;
	/** As linhas de grade, do zero ao topo. */
	marcas: number[];
	/** Fração de 0 a 1 — quanto da altura este valor ocupa. */
	fracao: (v: number) => number;
}

const PASSOS = [1, 2, 2.5, 5, 10];

/** Um topo redondo acima do maior valor. `250,3` vira `300`, não `250,3`. */
export function topoRedondo(maior: number): number {
	if (maior <= 0) return 1;
	const ordem = 10 ** Math.floor(Math.log10(maior));
	for (const p of PASSOS) {
		const alvo = p * ordem;
		if (alvo >= maior) return alvo;
	}
	return 10 * ordem;
}

export function escalaDe(valores: readonly number[], marcas = 4): Escala {
	/**
	 * Valor negativo não entra: nenhum gráfico do catálogo tem medida que possa
	 * ser negativa, e um eixo que suporta o que não existe é código que ninguém
	 * testa e que quebra no dia em que passa a existir.
	 */
	const maior = Math.max(0, ...valores);
	const maximo = topoRedondo(maior);

	return {
		maximo,
		marcas: Array.from({ length: marcas + 1 }, (_, i) => (maximo / marcas) * i),
		fracao: (v) => (maximo === 0 ? 0 : Math.min(1, Math.max(0, v / maximo))),
	};
}

/**
 * A soma por posição, para barra empilhada.
 *
 * A escala de um empilhado é a do **total**, não a da maior série. É o erro que
 * faz a pilha estourar para fora da moldura no primeiro dia bom de vendas.
 */
export function totaisPorPosicao(series: ReadonlyArray<{ valores: number[] }>): number[] {
	const tamanho = Math.max(0, ...series.map((s) => s.valores.length));
	return Array.from({ length: tamanho }, (_, i) =>
		series.reduce((a, s) => a + (s.valores[i] ?? 0), 0),
	);
}
