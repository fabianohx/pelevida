/**
 * Estoque: qual lote gastar, e o que precisa de atenção.
 *
 * A regra do lote é a mesma dos pacotes — **o que vence primeiro** — mas aqui
 * o motivo é dinheiro direto: um frasco de toxina vencido é R$ 800 no lixo, e
 * gastar o lote de validade longa enquanto o curto caminha para o vencimento é
 * como isso acontece sem ninguém decidir.
 */

export interface Lote {
	id: string;
	productId: string;
	produto: string;
	codigo: string;
	/** Nulo = não vence. */
	venceEm: Date | null;
	quantidade: number;
	minimo: number;
	custoUnitarioCents: number | null;
}

/**
 * O que a régua de atenção realmente lê.
 *
 * Existe para quem só quer a contagem: o trilho conta lotes fora de "em ordem"
 * em toda navegação, e trazer nome de produto, código e custo de cada lote para
 * jogar fora é o tipo de desperdício que só a clínica com quinze anos de
 * histórico sente. `Lote` continua servindo — é um supertipo deste.
 */
export type LoteMedido = Pick<Lote, "venceEm" | "quantidade" | "minimo">;

export type Atencao = "acabou" | "acabando" | "vence" | "vencido" | "ok";

/**
 * Quantos dias antes do vencimento o lote vira manchete.
 *
 * Sessenta é o prazo em que ainda dá para vender ou remanejar. Trinta já é
 * tarde para uma clínica que agenda com duas semanas de antecedência.
 */
export const DIAS_DE_AVISO_DE_VALIDADE = 60;

export function atencaoDoLote(l: LoteMedido, hoje: Date): Atencao {
	if (l.venceEm !== null && diasAte(l.venceEm, hoje) < 0) return "vencido";
	if (l.quantidade <= 0) return "acabou";
	/**
	 * Validade vence quantidade na ordem de atenção: um lote cheio que vence
	 * em duas semanas é um problema maior que um lote quase acabando.
	 */
	if (l.venceEm !== null && diasAte(l.venceEm, hoje) <= DIAS_DE_AVISO_DE_VALIDADE) return "vence";
	if (l.quantidade <= l.minimo) return "acabando";
	return "ok";
}

function diasAte(quando: Date, hoje: Date): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.floor((zerar(quando).getTime() - zerar(hoje).getTime()) / dia);
}

function zerar(d: Date): Date {
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export interface BaixaPlanejada {
	lotId: string;
	quantidade: number;
}

export type ResultadoDaBaixa =
	| { ok: true; baixas: BaixaPlanejada[] }
	| { ok: false; motivo: "sem_estoque"; disponivel: number; mensagem: string };

/**
 * De quais lotes tirar, para uma quantidade.
 *
 * **O que vence primeiro, e pode ser mais de um lote.** Tirar tudo de um só e
 * recusar quando ele não cobre seria recusar uma venda que o estoque tem — só
 * que espalhada.
 *
 * Lote vencido não entra. Vencido em prateleira não é estoque, é descarte
 * esperando alguém reparar.
 */
export function planejarBaixa(
	lotes: readonly Lote[],
	productId: string,
	quantidade: number,
	hoje: Date,
): ResultadoDaBaixa {
	const disponiveis = lotes
		.filter((l) => l.productId === productId && l.quantidade > 0)
		.filter((l) => atencaoDoLote(l, hoje) !== "vencido")
		.sort(
			(a, b) =>
				ordemDeValidade(a) - ordemDeValidade(b) || a.codigo.localeCompare(b.codigo, "pt-BR"),
		);

	const total = disponiveis.reduce((s, l) => s + l.quantidade, 0);
	if (total < quantidade) {
		return {
			ok: false,
			motivo: "sem_estoque",
			disponivel: total,
			mensagem: total === 0 ? "Sem estoque deste produto." : `Só há ${formatar(total)} em estoque.`,
		};
	}

	const baixas: BaixaPlanejada[] = [];
	let falta = quantidade;
	for (const l of disponiveis) {
		if (falta <= 0) break;
		const tira = Math.min(falta, l.quantidade);
		baixas.push({ lotId: l.id, quantidade: tira });
		falta -= tira;
	}
	return { ok: true, baixas };
}

/** Sem validade vai por último, não primeiro. */
function ordemDeValidade(l: Lote): number {
	return l.venceEm === null ? Number.POSITIVE_INFINITY : l.venceEm.getTime();
}

function formatar(n: number): string {
	return Number.isInteger(n)
		? String(n)
		: n
				.toFixed(3)
				.replace(/\.?0+$/, "")
				.replace(".", ",");
}

// ── as manchetes da tela ──────────────────────────────────────────────

export interface Manchetes {
	acabou: number;
	acabando: number;
	vence: number;
}

/**
 * Os três números que ficam acima da lista.
 *
 * Acima, e não como coluna: coluna se procura, manchete se vê. Estoque que
 * acabou descoberto na hora do atendimento é uma cliente remarcada.
 *
 * **Vencido conta como "acabou"** para quem lê: o frasco existe e não pode ser
 * usado, e chamar isso de "em estoque" é a definição do erro.
 */
export function manchetes(lotes: readonly Lote[], hoje: Date): Manchetes {
	const porProduto = new Map<string, Atencao[]>();
	for (const l of lotes) {
		const lista = porProduto.get(l.productId) ?? [];
		lista.push(atencaoDoLote(l, hoje));
		porProduto.set(l.productId, lista);
	}

	let acabou = 0;
	let acabando = 0;
	let vence = 0;

	for (const estados of porProduto.values()) {
		/**
		 * A contagem é **por produto**, não por lote. Três lotes zerados do
		 * mesmo produto são um problema, não três — e "12 acabaram" quando são
		 * quatro produtos é uma manchete que ninguém acredita na segunda vez.
		 */
		const utilizavel = estados.some((e) => e !== "acabou" && e !== "vencido");
		if (!utilizavel) acabou += 1;
		else if (estados.some((e) => e === "acabando")) acabando += 1;
		if (estados.some((e) => e === "vence")) vence += 1;
	}

	return { acabou, acabando, vence };
}

/** A ordem da lista: o que precisa de ação nunca fica abaixo da dobra. */
const PESO: Record<Atencao, number> = { acabou: 0, vencido: 1, vence: 2, acabando: 3, ok: 4 };

export function ordenarPorAtencao(lotes: readonly Lote[], hoje: Date): Lote[] {
	return [...lotes].sort((a, b) => {
		const pa = PESO[atencaoDoLote(a, hoje)];
		const pb = PESO[atencaoDoLote(b, hoje)];
		if (pa !== pb) return pa - pb;
		return ordemDeValidade(a) - ordemDeValidade(b);
	});
}

/** A frase do lote, com a conta à mostra. */
export function fraseDoLote(l: Lote, hoje: Date): string {
	const estado = atencaoDoLote(l, hoje);
	const qtd = `${formatar(l.quantidade)} em estoque`;

	if (estado === "vencido") return `Vencido. ${qtd} para descarte.`;
	if (estado === "acabou") return "Acabou.";
	if (estado === "vence") {
		const dias = diasAte(l.venceEm as Date, hoje);
		return dias === 0
			? `${qtd} · vence hoje`
			: `${qtd} · vence em ${dias} ${dias === 1 ? "dia" : "dias"}`;
	}
	if (estado === "acabando") return `${qtd} · mínimo é ${formatar(l.minimo)}`;
	return qtd;
}
