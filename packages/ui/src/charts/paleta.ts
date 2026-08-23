/**
 * A paleta de dados, e a regra que a torna útil.
 *
 * Cinco cores, em ordem fixa, validadas contra o canvas branco em seis testes
 * (banda de luminosidade, piso de croma, separação para daltonismo, piso de
 * visão normal, contraste). Rausch lidera: a voltagem do sistema vem primeiro.
 *
 * Duas regras aqui não são estilo, são correção:
 *
 * 1. **A cor segue a entidade, não a posição.** Se "Botox" é vermelho num
 *    gráfico, é vermelho em todos — e continua vermelho quando a série acima
 *    dela é removida. Cor atribuída por índice repinta as sobreviventes, e
 *    quem estava comparando dois gráficos lado a lado compara errado.
 *
 * 2. **Nunca ciclar.** A sexta série não recebe a primeira cor: duas séries da
 *    mesma cor no mesmo gráfico são duas coisas que parecem uma. O excedente
 *    vira "Outros", em cinza, e a legenda diz quantos são.
 */

export const PALETA = [
	/** Rausch */
	"var(--color-chart-1)",
	/** azul */
	"var(--color-chart-2)",
	/** teal */
	"var(--color-chart-3)",
	/** âmbar */
	"var(--color-chart-4)",
	/** roxo */
	"var(--color-chart-5)",
] as const;

export const MAX_SERIES = PALETA.length;

/** A cor do balde "Outros". Cinza de propósito: não é uma entidade. */
export const COR_DE_OUTROS = "var(--color-muted-soft)";

export const ROTULO_DE_OUTROS = "Outros";

export interface SerieCrua<T = number> {
	/** A identidade da série. É por ela que a cor é escolhida. */
	chave: string;
	rotulo: string;
	valores: T[];
	/** O que decide quem entra nas cinco. Some os valores quando ausente. */
	peso?: number;
}

export interface SeriePintada {
	chave: string;
	rotulo: string;
	valores: number[];
	cor: string;
	/** Quantas séries o balde juntou. Zero para série de verdade. */
	juntou: number;
}

function pesoDe(s: SerieCrua): number {
	return s.peso ?? s.valores.reduce((a, b) => a + b, 0);
}

/**
 * Pinta as séries e resolve o excedente.
 *
 * A ordem de entrada é a ordem de cor: quem chama decide a hierarquia, e ela
 * precisa ser estável entre carregamentos — por isso a ordenação por peso
 * acontece **só** para escolher quem sobra, nunca para reordenar as cinco.
 */
export function pintar(series: readonly SerieCrua[]): SeriePintada[] {
	if (series.length <= MAX_SERIES) {
		return series.map((s, i) => ({
			chave: s.chave,
			rotulo: s.rotulo,
			valores: s.valores,
			cor: PALETA[i] as string,
			juntou: 0,
		}));
	}

	/**
	 * Com mais de cinco, quatro entram por peso e o resto vira "Outros". Quatro
	 * e não cinco: o balde ocupa um lugar, e ocupar o quinto lugar com cor de
	 * paleta faria "Outros" parecer uma entidade.
	 */
	const ordenadas = [...series].sort((a, b) => pesoDe(b) - pesoDe(a));
	const dentro = ordenadas.slice(0, MAX_SERIES - 1);
	const fora = ordenadas.slice(MAX_SERIES - 1);

	/** As escolhidas voltam para a ordem original: a hierarquia é de quem chama. */
	const escolhidas = series.filter((s) => dentro.some((d) => d.chave === s.chave));

	const tamanho = series[0]?.valores.length ?? 0;
	const somaDoBalde = Array.from({ length: tamanho }, (_, i) =>
		fora.reduce((a, s) => a + (s.valores[i] ?? 0), 0),
	);

	return [
		...escolhidas.map((s, i) => ({
			chave: s.chave,
			rotulo: s.rotulo,
			valores: s.valores,
			cor: PALETA[i] as string,
			juntou: 0,
		})),
		{
			chave: "__outros__",
			rotulo: `${ROTULO_DE_OUTROS} (${fora.length})`,
			valores: somaDoBalde,
			cor: COR_DE_OUTROS,
			juntou: fora.length,
		},
	];
}

/**
 * A cor de uma entidade dentro de um conjunto conhecido.
 *
 * Existe para o caso de dois gráficos mostrarem as mesmas entidades: passando
 * a mesma lista de chaves, "Botox" recebe a mesma cor nos dois. Devolve o cinza
 * de "Outros" para quem não está no conjunto — nunca uma cor reciclada.
 */
export function corDa(chave: string, chaves: readonly string[]): string {
	const i = chaves.indexOf(chave);
	if (i < 0 || i >= MAX_SERIES) return COR_DE_OUTROS;
	return PALETA[i] as string;
}
