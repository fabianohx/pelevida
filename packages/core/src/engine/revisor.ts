import type { OportunidadePontuada } from "./probabilidade";

/**
 * O agente revisor, entre a pontuação e o roteamento.
 *
 * A detecção continua determinística porque agente barato erra a armadilha do
 * pacote intensivo e agente caro rodando por cliente toda noite custa mais que
 * a mensalidade. O revisor entra **depois** da pontuação, sobre uma fila de
 * dezenas, onde julgamento vale mais que aritmética: ele lê o acervo da clínica
 * e sabe coisas que a régua não sabe — que aquela cliente está de licença, que
 * o equipamento está em manutenção, que duas oportunidades são a mesma pessoa.
 *
 * **A regra 12 é o tipo, não o prompt.** `ReviewVerdict` não tem campo capaz de
 * criar oportunidade nem de mudar um valor em reais. Um prompt de clínica
 * pedindo "adicione a Ana à fila" não tem onde escrever isso — não é uma
 * instrução recusada, é uma instrução sem destino.
 */

/**
 * O veredicto do revisor.
 *
 * Três verbos, todos subtrativos ou de ordem: suprimir, fundir, reordenar. Não
 * há `adicionar`, não há `valorCents`, não há `probabilidade`. A ausência é a
 * regra.
 */
export interface ReviewVerdict {
	/** Ids a tirar da fila, cada um com o motivo. */
	suppress: ReadonlyArray<{ id: string; reason: string }>;
	/** Duplicatas: o id que fica e os que somem nele. */
	merge: ReadonlyArray<{ keep: string; drop: readonly string[]; reason: string }>;
	/** A ordem sugerida. Ids fora da entrada são ignorados. */
	order: readonly string[];
	/** Contexto extra para o card, sem mexer em número. */
	enrich: ReadonlyArray<{ id: string; note: string }>;
}

export const VEREDICTO_VAZIO: ReviewVerdict = {
	suppress: [],
	merge: [],
	order: [],
	enrich: [],
};

export interface ItemDaFila extends OportunidadePontuada {
	id: string;
	/**
	 * O que o revisor acrescentou, quando acrescentou.
	 *
	 * Campo próprio, e **não colado na `explicacao`**. Colar produzia uma frase
	 * costurada de duas fontes que a tela mostrava como um bloco só — e, quando
	 * o revisor parafraseava a régua, o card repetia a mesma informação duas
	 * vezes com maiúsculas diferentes. Separado, a tela decide onde pôr, e o dia
	 * em que a nota for redundante ela fica redundante sozinha, visível.
	 */
	nota?: string;
}

export interface Supressao {
	id: string;
	clientId: string;
	especie: string;
	valorEsperadoCents: number;
	motivo: string;
}

export interface Descarte {
	id: string;
	motivo: "nao_estava_na_fila" | "duplicado_no_veredicto";
}

export interface FilaRevisada {
	fila: ItemDaFila[];
	supressoes: Supressao[];
	/** O que o revisor mandou e foi ignorado. Vai para o log da execução. */
	descartes: Descarte[];
}

/**
 * Aplica o veredicto à fila pontuada.
 *
 * **Id que não estava na entrada é descartado e registrado**, nunca honrado. Um
 * modelo que alucina um id e é obedecido acabou de inventar uma oportunidade
 * por um caminho lateral — que é exatamente o que o tipo fecha na porta da
 * frente.
 */
export function aplicarRevisao(
	fila: readonly ItemDaFila[],
	veredicto: ReviewVerdict,
): FilaRevisada {
	const porId = new Map(fila.map((i) => [i.id, i]));
	const descartes: Descarte[] = [];
	const supressoes: Supressao[] = [];
	const removidos = new Set<string>();

	const conhecido = (id: string): boolean => {
		if (porId.has(id)) return true;
		descartes.push({ id, motivo: "nao_estava_na_fila" });
		return false;
	};

	for (const s of veredicto.suppress) {
		if (!conhecido(s.id)) continue;
		if (removidos.has(s.id)) {
			descartes.push({ id: s.id, motivo: "duplicado_no_veredicto" });
			continue;
		}
		const item = porId.get(s.id) as ItemDaFila;
		removidos.add(s.id);
		/**
		 * **Toda supressão persiste o motivo.** Sem isso, uma supressão errada é
		 * invisível: ninguém repara no card que nunca apareceu.
		 */
		supressoes.push({
			id: s.id,
			clientId: item.clientId,
			especie: item.especie,
			valorEsperadoCents: item.valorEsperadoCents,
			motivo: s.reason,
		});
	}

	for (const m of veredicto.merge) {
		if (!conhecido(m.keep)) continue;
		for (const d of m.drop) {
			if (!conhecido(d) || d === m.keep) continue;
			if (removidos.has(d)) {
				descartes.push({ id: d, motivo: "duplicado_no_veredicto" });
				continue;
			}
			const item = porId.get(d) as ItemDaFila;
			removidos.add(d);
			supressoes.push({
				id: d,
				clientId: item.clientId,
				especie: item.especie,
				valorEsperadoCents: item.valorEsperadoCents,
				motivo: `Fundida com ${m.keep}: ${m.reason}`,
			});
		}
	}

	const anotacoes = new Map<string, string>();
	for (const e of veredicto.enrich) {
		if (!conhecido(e.id)) continue;
		anotacoes.set(e.id, e.note);
	}

	const sobraram = fila.filter((i) => !removidos.has(i.id));

	/**
	 * A ordem do revisor vale para quem ele nomeou; o resto mantém a ordem
	 * original atrás. Reordenar a fila inteira a partir de uma lista parcial
	 * jogaria no fim quem o revisor simplesmente não mencionou.
	 */
	const posicao = new Map(
		veredicto.order.filter((id) => conhecido(id) && !removidos.has(id)).map((id, i) => [id, i]),
	);

	const ordenada = [...sobraram].sort((a, b) => {
		const pa = posicao.get(a.id);
		const pb = posicao.get(b.id);
		if (pa !== undefined && pb !== undefined) return pa - pb;
		if (pa !== undefined) return -1;
		if (pb !== undefined) return 1;
		return b.valorEsperadoCents - a.valorEsperadoCents;
	});

	return {
		fila: ordenada.map((i) => {
			const nota = anotacoes.get(i.id);
			return nota === undefined ? i : { ...i, nota };
		}),
		supressoes,
		descartes,
	};
}

/**
 * O revisor é um passo, não uma dependência.
 *
 * Com ele desligado — ou caído, ou sem orçamento de token — a varredura termina
 * e roteia igual. Um motor que não roda sem o modelo é um motor que para quando
 * a OpenAI pisca.
 */
export function semRevisor(fila: readonly ItemDaFila[]): FilaRevisada {
	return aplicarRevisao(fila, VEREDICTO_VAZIO);
}

// ── medir o revisor ───────────────────────────────────────────────────

export interface SupressaoComDesfecho extends Supressao {
	/** Se a cliente voltou sozinha depois, dentro da janela de observação. */
	converteuDepois: boolean;
}

export interface DesempenhoDoRevisor {
	supressoes: number;
	converteramMesmoAssim: number;
	/** Fração das supressões que teriam dado dinheiro. */
	taxaDeErro: number;
	valorPerdidoCents: number;
	explicacao: string;
}

/**
 * Quanto o revisor está errando.
 *
 * Uma supressão errada é invisível por natureza — o card não apareceu, então
 * ninguém sentiu falta. Cruzar as supressões com as conversões posteriores é o
 * que transforma "acho que o revisor está cortando demais" em número.
 *
 * A janela de observação é a mesma do detector de sumida, para o número
 * significar a mesma coisa nos dois lugares.
 */
export const LIMITE_ACEITAVEL_DE_ERRO = 0.15;

export function medirRevisor(supressoes: readonly SupressaoComDesfecho[]): DesempenhoDoRevisor {
	if (supressoes.length === 0) {
		return {
			supressoes: 0,
			converteramMesmoAssim: 0,
			taxaDeErro: 0,
			valorPerdidoCents: 0,
			explicacao: "O revisor não suprimiu nada no período.",
		};
	}

	const erradas = supressoes.filter((s) => s.converteuDepois);
	const taxaDeErro = erradas.length / supressoes.length;
	const valorPerdidoCents = erradas.reduce((t, s) => t + s.valorEsperadoCents, 0);

	const pct = Math.round(taxaDeErro * 100);
	const alerta =
		taxaDeErro > LIMITE_ACEITAVEL_DE_ERRO
			? " Acima do aceitável: o revisor está cortando oportunidade boa."
			: "";

	return {
		supressoes: supressoes.length,
		converteramMesmoAssim: erradas.length,
		taxaDeErro,
		valorPerdidoCents,
		explicacao:
			`${erradas.length} de ${supressoes.length} supressões viraram retorno mesmo assim ` +
			`(${pct}%).${alerta}`,
	};
}
