/**
 * Contas a pagar e a receber.
 *
 * A taxa da maquininha é um campo próprio, e essa escolha é o assunto todo do
 * módulo: ela come de 3% a 5% de tudo que passa no cartão. Uma clínica que
 * lança o valor já líquido decide preço sobre um faturamento que nunca
 * existiu, e nunca descobre quanto está pagando à adquirente por ano.
 */

export type Direcao = "payable" | "receivable";
export type Metodo = "pix" | "card" | "cash" | "boleto" | "transfer";

export const METODOS: readonly Metodo[] = ["pix", "card", "cash", "boleto", "transfer"];

export const NOME_DO_METODO: Record<Metodo, string> = {
	pix: "Pix",
	card: "Cartão",
	cash: "Dinheiro",
	boleto: "Boleto",
	transfer: "Transferência",
};

export interface Lancamento {
	id: string;
	direcao: Direcao;
	contraparte: string | null;
	saleId: string | null;
	valorCents: number;
	/** A taxa da maquininha. Sempre positiva, sempre separada do valor. */
	taxaCents: number;
	venceEm: Date;
	quitadoEm: Date | null;
	metodo: Metodo | null;
	categoria: string | null;
}

export type MotivoDeRecusaDeLancamento =
	| "valor_invalido"
	| "taxa_invalida"
	| "taxa_maior_que_valor"
	| "taxa_sem_cartao"
	| "sem_contraparte";

export interface RecusaDeLancamento {
	motivo: MotivoDeRecusaDeLancamento;
	mensagem: string;
}

export interface PedidoDeLancamento {
	direcao: Direcao;
	contraparte: string | null;
	saleId: string | null;
	valorCents: number;
	taxaCents: number;
	venceEm: Date;
	metodo: Metodo | null;
	categoria: string | null;
}

export type ResultadoDoLancamento =
	| { ok: true; lancamento: PedidoDeLancamento }
	| { ok: false; recusas: RecusaDeLancamento[] };

export function validarLancamento(p: PedidoDeLancamento): ResultadoDoLancamento {
	const recusas: RecusaDeLancamento[] = [];

	if (!Number.isInteger(p.valorCents) || p.valorCents <= 0) {
		recusas.push({ motivo: "valor_invalido", mensagem: "O valor precisa ser maior que zero." });
	}
	if (!Number.isInteger(p.taxaCents) || p.taxaCents < 0) {
		recusas.push({ motivo: "taxa_invalida", mensagem: "A taxa não pode ser negativa." });
	}
	if (p.taxaCents > p.valorCents) {
		/** A maquininha cobrando mais que a venda é erro de digitação, sempre. */
		recusas.push({
			motivo: "taxa_maior_que_valor",
			mensagem: "A taxa é maior que o valor do lançamento.",
		});
	}
	if (p.taxaCents > 0 && p.metodo !== "card") {
		/**
		 * Taxa em Pix ou dinheiro não existe. Aceitar aqui faria a soma de taxas
		 * do mês incluir um número que não é taxa, e a clínica concluir que o
		 * cartão custa menos do que custa.
		 */
		recusas.push({
			motivo: "taxa_sem_cartao",
			mensagem: "Taxa só existe em cartão.",
		});
	}
	if (!p.saleId && (p.contraparte === null || p.contraparte.trim() === "")) {
		/** Lançamento sem venda e sem nome é uma linha que ninguém consegue explicar depois. */
		recusas.push({
			motivo: "sem_contraparte",
			mensagem: "Diga de quem é a conta.",
		});
	}

	if (recusas.length > 0) return { ok: false, recusas };
	return {
		ok: true,
		lancamento: { ...p, contraparte: p.contraparte?.trim() || null },
	};
}

/** O que de fato entra no caixa. */
export function liquidoCents(l: Pick<Lancamento, "valorCents" | "taxaCents">): number {
	return l.valorCents - l.taxaCents;
}

// ── a taxa do cartão ──────────────────────────────────────────────────

/**
 * A taxa a partir do percentual da adquirente.
 *
 * Arredonda **para cima**: a adquirente arredonda a favor dela, e uma
 * conciliação que erra um centavo por venda erra o mês inteiro.
 */
export function taxaDoCartao(valorCents: number, percentual: number): number {
	if (percentual <= 0) return 0;
	return Math.ceil((valorCents * percentual) / 100);
}

/**
 * Quanto o cartão custou no período, e o que isso representa.
 *
 * A frase existe porque o número sozinho não move ninguém. "R$ 4.120 em taxas"
 * é abstrato; "R$ 4.120, 3,8% do que passou no cartão" é uma conversa com a
 * adquirente.
 */
export function fraseDasTaxas(brutoCents: number, taxaCents: number): string {
	if (taxaCents === 0) return "Sem taxa de cartão no período.";
	const pct = ((taxaCents / brutoCents) * 100).toFixed(1).replace(".", ",");
	return `${emReais(taxaCents)} em taxas — ${pct}% do que passou no cartão.`;
}

// ── o que está vencendo ───────────────────────────────────────────────

export type SituacaoDaConta = "vencida" | "vence_hoje" | "a_vencer" | "quitada";

export function situacaoDaConta(l: Lancamento, hoje: Date): SituacaoDaConta {
	if (l.quitadoEm !== null) return "quitada";
	const dias = diasAte(l.venceEm, hoje);
	if (dias < 0) return "vencida";
	if (dias === 0) return "vence_hoje";
	return "a_vencer";
}

function diasAte(quando: Date, hoje: Date): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.floor((zerar(quando).getTime() - zerar(hoje).getTime()) / dia);
}

function zerar(d: Date): Date {
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export interface ResumoDeContas {
	vencidasCents: number;
	vencidas: number;
	venceHojeCents: number;
	proximosSeteCents: number;
}

/**
 * O que a tela mostra acima da lista.
 *
 * Vencido primeiro e sozinho: é a única categoria em que já houve dano. O
 * resto é planejamento.
 */
export function resumirContas(
	lancamentos: readonly Lancamento[],
	direcao: Direcao,
	hoje: Date,
): ResumoDeContas {
	const abertas = lancamentos.filter((l) => l.direcao === direcao && l.quitadoEm === null);

	let vencidasCents = 0;
	let vencidas = 0;
	let venceHojeCents = 0;
	let proximosSeteCents = 0;

	for (const l of abertas) {
		const dias = diasAte(l.venceEm, hoje);
		if (dias < 0) {
			vencidasCents += l.valorCents;
			vencidas += 1;
		} else if (dias === 0) {
			venceHojeCents += l.valorCents;
		} else if (dias <= 7) {
			proximosSeteCents += l.valorCents;
		}
	}

	return { vencidasCents, vencidas, venceHojeCents, proximosSeteCents };
}

export function emReais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
