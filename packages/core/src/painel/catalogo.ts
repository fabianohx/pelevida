/**
 * O catálogo de gráficos. **Fixo em código.**
 *
 * Não é um construtor de fórmulas, e a diferença é a razão de este arquivo
 * existir. Um construtor de fórmulas transfere para a clínica a
 * responsabilidade de saber o que é receita, o que é venda cancelada e o que
 * é pacote consumido — as três coisas que este sistema passou meses acertando.
 * A clínica escolhe **quais** gráficos vê e em que ordem; nunca o que eles
 * calculam.
 *
 * Um widget guardado apontando para um id que não existe mais é ignorado, e
 * é por isso que o catálogo tem que ser consultável de fora.
 */

export type Agrupamento = "dia" | "semana" | "mes";
/**
 * A janela de tempo do gráfico.
 *
 * `Janela` e não `Janela`: `Janela` já é manhã/tarde/noite na agenda, e dois
 * tipos com o mesmo nome no mesmo pacote é o começo de um import errado que
 * compila.
 */
export type Janela = "7d" | "30d" | "90d" | "12m";

export interface ItemDoCatalogo {
	id: string;
	titulo: string;
	/** Uma frase dizendo o que ele responde. Aparece no seletor. */
	nota: string;
	feitio: "barras" | "barras-horizontais";
	/** Agrupamentos que fazem sentido. Vazio = o gráfico não é temporal. */
	agrupamentos: Agrupamento[];
}

export const CATALOGO: readonly ItemDoCatalogo[] = [
	{
		id: "receita",
		titulo: "Receita",
		nota: "Quanto entrou, sem venda cancelada.",
		feitio: "barras",
		agrupamentos: ["dia", "semana", "mes"],
	},
	{
		id: "atendimentos",
		titulo: "Atendimentos",
		nota: "Quantos atendimentos aconteceram.",
		feitio: "barras",
		agrupamentos: ["dia", "semana", "mes"],
	},
	{
		id: "servicos",
		titulo: "Serviços mais vendidos",
		nota: "Ranking por receita no período.",
		feitio: "barras-horizontais",
		agrupamentos: [],
	},
	{
		id: "profissionais",
		titulo: "Receita por profissional",
		nota: "Quem atendeu o quê, em reais.",
		feitio: "barras-horizontais",
		agrupamentos: [],
	},
	{
		id: "formas-de-pagamento",
		titulo: "Formas de pagamento",
		nota: "Como a clínica recebeu, já descontada a taxa.",
		feitio: "barras-horizontais",
		agrupamentos: [],
	},
] as const;

const POR_ID = new Map(CATALOGO.map((c) => [c.id, c]));

export function doCatalogo(id: string): ItemDoCatalogo | null {
	return POR_ID.get(id) ?? null;
}

export interface WidgetNoPainel {
	id: string;
	posicao: number;
	agrupamento: Agrupamento;
	janela: Janela;
}

export const AGRUPAMENTO_PADRAO: Agrupamento = "dia";
export const JANELA_PADRAO: Janela = "30d";

const AGRUPAMENTOS: Agrupamento[] = ["dia", "semana", "mes"];
const JANELAS: Janela[] = ["7d", "30d", "90d", "12m"];

/**
 * O painel que uma clínica nova vê. **O dia primeiro.**
 *
 * Quem abre o sistema de manhã quer saber sobre hoje, não sobre o trimestre. O
 * relatório do trimestre é uma decisão; o dia é uma rotina.
 */
export const PAINEL_PADRAO: WidgetNoPainel[] = [
	{ id: "receita", posicao: 0, agrupamento: "dia", janela: "30d" },
	{ id: "atendimentos", posicao: 1, agrupamento: "dia", janela: "30d" },
	{ id: "servicos", posicao: 2, agrupamento: "dia", janela: "30d" },
];

/**
 * Aceita só o que o catálogo conhece.
 *
 * O painel guardado é dado de meses atrás lido por código de hoje. Um gráfico
 * que saiu do catálogo, um agrupamento que ele não suporta, uma posição
 * duplicada — os três quebram a tela de um jeito que só aparece para quem
 * personalizou o painel naquela versão.
 */
export function limparPainel(bruto: unknown): WidgetNoPainel[] {
	if (!Array.isArray(bruto)) return PAINEL_PADRAO;

	const vistos = new Set<string>();
	const limpos: WidgetNoPainel[] = [];

	for (const w of bruto) {
		if (typeof w?.id !== "string") continue;
		const item = doCatalogo(w.id);
		if (!item || vistos.has(w.id)) continue;
		vistos.add(w.id);

		const agrupamento: Agrupamento =
			item.agrupamentos.length === 0
				? AGRUPAMENTO_PADRAO
				: AGRUPAMENTOS.includes(w.agrupamento) && item.agrupamentos.includes(w.agrupamento)
					? w.agrupamento
					: (item.agrupamentos[0] as Agrupamento);

		limpos.push({
			id: w.id,
			/** A posição é reatribuída pela ordem da lista: buraco e empate somem. */
			posicao: limpos.length,
			agrupamento,
			janela: JANELAS.includes(w.janela) ? w.janela : JANELA_PADRAO,
		});
	}

	return limpos;
}
