import type { EspecieDeOportunidade } from "./detectores";

/**
 * Probabilidade de retorno, com partida a frio.
 *
 * Uma clínica nova não tem histórico, e um modelo sem histórico devolve `NaN`
 * ou zero — os dois piores números possíveis. Zero faz o motor não sugerir
 * nada e a clínica concluir que o produto não funciona; `NaN` atravessa a conta
 * inteira e aparece como "R$ NaN em risco" na tela.
 *
 * A saída é sempre um número entre zero e um. **Sempre.** É a única garantia
 * que importa aqui.
 *
 * O método é a mistura bayesiana clássica: começa na taxa da indústria e
 * caminha para a taxa local conforme a evidência local chega. Não é
 * sofisticado, e a falta de sofisticação é a virtude — dá para explicar a
 * conta para a dona da clínica em duas frases.
 */

/**
 * As taxas de conversão de partida, por espécie de oportunidade.
 *
 * Vêm da pesquisa (`.fabs-orch/research/SINTESE.md`) e são conservadoras: uma
 * estimativa alta demais faz o motor prometer receita que não vem, e o número
 * na tela é o que a clínica usa para decidir se vale o esforço.
 */
export const PRIOR_DA_INDUSTRIA: Record<EspecieDeOportunidade, number> = {
	/** Ciclo clínico vencido é o mais forte: a cliente já queria voltar. */
	return_due: 0.35,
	lapsed: 0.12,
	first_visit_risk: 0.2,
	/** Crédito parado é dinheiro que já é dela; converte bem. */
	idle_credit: 0.3,
	plan_expiring: 0.4,
	birthday: 0.08,
	/** Pós-procedimento não é venda: a conversão aqui é resposta, não retorno. */
	post_procedure: 0.5,
	/** Buraco na agenda depende de haver quem chamar; a taxa é da lista de espera. */
	schedule_gap: 0.45,
};

/**
 * Quantas observações locais valem tanto quanto o prior.
 *
 * É o peso do palpite da indústria, medido na mesma moeda da evidência local.
 * Trinta é o número em que uma clínica com um mês de uso já move a agulha sem
 * que três respostas de sorte virem uma taxa de 100%.
 */
export const PESO_DO_PRIOR = 30;

export interface EstatisticaLocal {
	especie: EspecieDeOportunidade;
	/** Quantas mensagens desta espécie a clínica já mandou. */
	enviadas: number;
	/** Quantas viraram retorno. */
	converteram: number;
}

/**
 * A probabilidade de uma oportunidade virar retorno.
 *
 * `(converteram + prior × peso) / (enviadas + peso)`. Com zero local, é
 * exatamente o prior; com muita evidência local, o prior desaparece.
 *
 * **Nunca devolve `NaN` nem zero por falta de dado.** O denominador nunca é
 * zero porque `PESO_DO_PRIOR` é positivo — é essa a razão de ele existir, mais
 * até que a estatística.
 */
export function probabilidade(especie: EspecieDeOportunidade, local?: EstatisticaLocal): number {
	const prior = PRIOR_DA_INDUSTRIA[especie];

	if (!local || local.enviadas <= 0) return prior;

	/**
	 * Dado local incoerente — mais conversões que envios — é tratado como dado
	 * ausente, não corrigido em silêncio. Uma taxa acima de 1 vazando para a
	 * tela viraria "112% de chance".
	 */
	if (local.converteram < 0 || local.converteram > local.enviadas) return prior;

	return (local.converteram + prior * PESO_DO_PRIOR) / (local.enviadas + PESO_DO_PRIOR);
}

export interface OportunidadePontuada {
	especie: EspecieDeOportunidade;
	clientId: string;
	valorCents: number;
	explicacao: string;
	probabilidade: number;
	/** Valor × probabilidade. É o número que ordena a fila. */
	valorEsperadoCents: number;
	/** Se a conta usou dado da clínica ou só o palpite da indústria. */
	baseadoEmDadoLocal: boolean;
}

/**
 * O valor esperado: quanto essa oportunidade vale, em média.
 *
 * É o que ordena o Radar. Ordenar por valor bruto colocaria uma oportunidade de
 * R$ 3.000 com 5% de chance na frente de uma de R$ 800 com 60% — e a segunda
 * traz mais dinheiro.
 */
export function pontuar(
	o: { especie: EspecieDeOportunidade; clientId: string; valorCents: number; explicacao: string },
	local?: EstatisticaLocal,
): OportunidadePontuada {
	const p = probabilidade(o.especie, local);
	return {
		...o,
		probabilidade: p,
		valorEsperadoCents: Math.round(o.valorCents * p),
		baseadoEmDadoLocal: (local?.enviadas ?? 0) > 0,
	};
}

/**
 * A frase da probabilidade.
 *
 * Diz **de onde veio o número**, porque a clínica que não sabe se está vendo
 * uma média de mercado ou o próprio histórico não consegue julgar o palpite. E
 * é sempre rotulada como estimativa: `PRODUCT.md` proíbe apresentar previsão
 * como fato.
 */
export function fraseDaProbabilidade(o: OportunidadePontuada): string {
	const pct = Math.round(o.probabilidade * 100);
	const origem = o.baseadoEmDadoLocal
		? "com base no histórico da clínica"
		: "estimativa de mercado, ainda sem histórico da clínica";
	return `${pct}% de chance estimada — ${origem}.`;
}

/**
 * Ordena as oportunidades pelo valor esperado.
 *
 * Empate cai no valor bruto: entre duas com o mesmo esperado, a de bilhete
 * maior é a que dá mais margem para negociar.
 */
export function ordenarPorValorEsperado(
	pontuadas: readonly OportunidadePontuada[],
): OportunidadePontuada[] {
	return [...pontuadas].sort(
		(a, b) => b.valorEsperadoCents - a.valorEsperadoCents || b.valorCents - a.valorCents,
	);
}
