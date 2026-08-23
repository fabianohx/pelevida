import type { ItemDaVenda } from "./venda";

/**
 * Pacote promocional: serviços e produtos num preço abaixo da soma das partes.
 *
 * A regra que dá nome à tarefa é uma recusa: **um combo que custa a soma das
 * partes, ou mais, não é promoção**. Deixar passar cria uma vitrine com
 * "economize R$ 0" — ou pior, com economia negativa —, e uma vitrine assim
 * ensina a cliente a conferir a conta da clínica.
 */

export type SituacaoDoCombo = "draft" | "active" | "retired";

export interface ItemDoCombo {
	especie: "service" | "product";
	serviceId: string | null;
	productId: string | null;
	descricao: string;
	quantidade: number;
	/** Preço de tabela congelado na montagem. */
	tabelaCents: number;
}

export interface Combo {
	id: string;
	nome: string;
	precoCents: number;
	/** Nulo = as sessões concedidas não vencem. */
	validadeDias: number | null;
	situacao: SituacaoDoCombo;
	destaque: boolean;
	itens: ItemDoCombo[];
}

export type MotivoDeRecusaDeCombo =
	| "sem_nome"
	| "sem_itens"
	| "preco_invalido"
	| "nao_e_promocao"
	| "item_sem_alvo"
	| "quantidade_invalida";

export interface RecusaDeCombo {
	motivo: MotivoDeRecusaDeCombo;
	mensagem: string;
}

export interface ComboValidado {
	nome: string;
	precoCents: number;
	validadeDias: number | null;
	situacao: SituacaoDoCombo;
	destaque: boolean;
	itens: ItemDoCombo[];
	somaDasPartesCents: number;
	economiaCents: number;
}

export type ResultadoDoCombo =
	| { ok: true; combo: ComboValidado }
	| { ok: false; recusas: RecusaDeCombo[] };

export function somaDasPartes(itens: readonly ItemDoCombo[]): number {
	return itens.reduce((s, i) => s + i.tabelaCents * i.quantidade, 0);
}

export function validarCombo(c: Omit<Combo, "id">): ResultadoDoCombo {
	const recusas: RecusaDeCombo[] = [];

	if (c.nome.trim() === "") {
		recusas.push({ motivo: "sem_nome", mensagem: "O pacote precisa de um nome." });
	}
	if (c.itens.length === 0) {
		recusas.push({ motivo: "sem_itens", mensagem: "O pacote está vazio." });
	}
	if (!Number.isInteger(c.precoCents) || c.precoCents <= 0) {
		recusas.push({ motivo: "preco_invalido", mensagem: "O preço precisa ser maior que zero." });
	}

	for (const i of c.itens) {
		const alvo = i.especie === "service" ? i.serviceId : i.productId;
		if (!alvo) {
			recusas.push({
				motivo: "item_sem_alvo",
				mensagem: `${i.descricao}: escolha o serviço ou o produto.`,
			});
		}
		if (!Number.isInteger(i.quantidade) || i.quantidade < 1) {
			recusas.push({
				motivo: "quantidade_invalida",
				mensagem: `${i.descricao}: a quantidade precisa ser um inteiro maior que zero.`,
			});
		}
	}

	const soma = somaDasPartes(c.itens);

	/**
	 * A recusa que define a tarefa. Só faz sentido conferir quando o resto
	 * fecha: um combo sem itens tem soma zero e acusaria "não é promoção",
	 * escondendo o erro de verdade.
	 */
	if (recusas.length === 0 && c.precoCents >= soma) {
		recusas.push({
			motivo: "nao_e_promocao",
			mensagem:
				`O pacote custa ${emReais(c.precoCents)} e as partes somam ${emReais(soma)}. ` +
				"Um pacote precisa custar menos que a soma.",
		});
	}

	if (recusas.length > 0) return { ok: false, recusas };

	return {
		ok: true,
		combo: {
			...c,
			nome: c.nome.trim(),
			somaDasPartesCents: soma,
			economiaCents: soma - c.precoCents,
		},
	};
}

function emReais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * A economia, como a cliente ouve.
 *
 * **Reais primeiro, percentual depois.** "Economize R$ 340" é uma frase que se
 * entende sem fazer conta; "economize 22%" exige saber de quanto. O percentual
 * vem junto porque ajuda a comparar dois combos, não porque é o número
 * principal.
 */
export function fraseDaEconomia(
	c: Pick<ComboValidado, "somaDasPartesCents" | "economiaCents">,
): string {
	const pct = Math.round((c.economiaCents / c.somaDasPartesCents) * 100);
	return `Economize ${emReais(c.economiaCents)} — ${pct}% sobre ${emReais(c.somaDasPartesCents)}.`;
}

/**
 * O combo virando linhas de venda.
 *
 * Cada linha entra com o **preço de tabela** e o combo aparece como desconto,
 * porque é isso que ele é. O recibo diz "Sérum 2 × R$ 120,00, desconto
 * R$ 47,00" em vez de um preço inventado que não existe em lugar nenhum — e
 * quando a cliente pergunta de onde saiu o número, há resposta.
 *
 * O desconto é distribuído **na proporção da tabela**, e o resto de centavos
 * vai para o último item. Concentrar o arredondamento num só mantém a soma
 * exata e é fácil de explicar; espalhar daria centavos a mais em uns e a menos
 * em outros.
 *
 * Serviço vira **pacote de sessões**, não serviço avulso: é isso que o combo
 * concede, e é o que a cliente vai consumir ao longo dos meses.
 */
export function itensDaVendaDoCombo(c: ComboValidado): ItemDaVenda[] {
	const soma = c.somaDasPartesCents;
	let restante = c.precoCents;

	return c.itens.map((i, indice) => {
		const brutoDaLinha = i.tabelaCents * i.quantidade;
		const ultimo = indice === c.itens.length - 1;

		/**
		 * `Math.min` com o que sobra: sem ele, o arredondamento das primeiras
		 * linhas pode passar do preço do combo e a última ficaria negativa —
		 * uma linha de estorno escondida dentro de uma promoção.
		 */
		const parte = ultimo
			? restante
			: Math.min(Math.round((brutoDaLinha / soma) * c.precoCents), restante);
		restante -= parte;

		const virarPacote = i.especie === "service";
		return {
			especie: virarPacote ? ("package" as const) : ("product" as const),
			serviceId: i.serviceId,
			productId: i.productId,
			descricao: i.descricao,
			/** O pacote é uma linha só que concede N sessões; produto tem N unidades. */
			quantidade: virarPacote ? 1 : i.quantidade,
			unitarioCents: virarPacote ? brutoDaLinha : i.tabelaCents,
			descontoCents: brutoDaLinha - parte,
			sessoes: virarPacote ? i.quantidade : null,
		};
	});
}
