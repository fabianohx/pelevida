import { emReais } from "./lancamento";

/**
 * Fluxo de caixa: o fechamento do dia e a projeção.
 *
 * **Todo número mostra a conta.** É a regra do `PRODUCT.md`, e aqui ela não é
 * estilo: um fechamento que diz "entrou R$ 4.210" sem dizer de onde é um número
 * que ninguém confere — e um que ninguém confere é um que ninguém percebe
 * quando erra.
 */

export interface FechamentoDoDia {
	dia: Date;
	recebidoBrutoCents: number;
	taxasCents: number;
	recebidoLiquidoCents: number;
	pagoCents: number;
	saldoCents: number;
}

/**
 * A conciliação do dia.
 *
 * Compara o que o financeiro registrou com o que o caixa vendeu. As duas
 * somas **têm** que bater, e quando não batem a diferença é sempre uma venda
 * sem lançamento ou um lançamento sem venda — nunca "arredondamento".
 */
export interface Conciliacao {
	bate: boolean;
	recebidoLiquidoCents: number;
	vendasLiquidasCents: number;
	diferencaCents: number;
	explicacao: string;
}

export function conciliar(f: FechamentoDoDia, vendasLiquidasCents: number): Conciliacao {
	const diferenca = f.recebidoLiquidoCents - vendasLiquidasCents;
	const bate = diferenca === 0;

	const conta =
		`${emReais(f.recebidoBrutoCents)} recebidos menos ${emReais(f.taxasCents)} de taxa ` +
		`= ${emReais(f.recebidoLiquidoCents)}`;

	if (bate)
		return {
			bate,
			recebidoLiquidoCents: f.recebidoLiquidoCents,
			vendasLiquidasCents,
			diferencaCents: 0,
			explicacao: `${conta}, igual às vendas do dia.`,
		};

	/**
	 * A frase diz de que lado está a sobra, porque as duas causas exigem ações
	 * opostas: mais no financeiro é lançamento sem venda; mais nas vendas é
	 * venda que ninguém lançou.
	 */
	const lado =
		diferenca > 0
			? `${emReais(diferenca)} a mais no financeiro que nas vendas — provável lançamento sem venda.`
			: `${emReais(-diferenca)} a mais nas vendas que no financeiro — provável venda sem lançamento.`;

	return {
		bate,
		recebidoLiquidoCents: f.recebidoLiquidoCents,
		vendasLiquidasCents,
		diferencaCents: diferenca,
		explicacao: `${conta}, contra ${emReais(vendasLiquidasCents)} em vendas. ${lado}`,
	};
}

// ── projeção ──────────────────────────────────────────────────────────

export interface ContaPrevista {
	direcao: "payable" | "receivable";
	valorCents: number;
	taxaCents: number;
	venceEm: Date;
}

export interface DiaProjetado {
	dia: string;
	entradasCents: number;
	saidasCents: number;
	/** Saldo acumulado desde o começo da projeção. */
	acumuladoCents: number;
}

/**
 * A projeção, dia a dia, a partir do que já está marcado.
 *
 * **Só o que existe**: conta lançada com vencimento. Não há previsão de venda
 * futura, e a ausência é deliberada — projetar receita que ninguém prometeu é
 * o jeito mais rápido de uma clínica se comprometer com um dinheiro que não
 * vem.
 *
 * A entrada entra **líquida**: a taxa do cartão já saiu, porque é o valor que
 * de fato cai na conta.
 */
export function projetar(
	contas: readonly ContaPrevista[],
	de: Date,
	dias: number,
	saldoInicialCents = 0,
): DiaProjetado[] {
	const porDia = new Map<string, { entradas: number; saidas: number }>();

	for (let i = 0; i < dias; i++) {
		porDia.set(diaIso(somarDias(de, i)), { entradas: 0, saidas: 0 });
	}

	for (const c of contas) {
		const chave = diaIso(c.venceEm);
		const alvo = porDia.get(chave);
		if (!alvo) continue;
		if (c.direcao === "receivable") alvo.entradas += c.valorCents - c.taxaCents;
		else alvo.saidas += c.valorCents;
	}

	let acumulado = saldoInicialCents;
	return [...porDia.entries()].map(([dia, v]) => {
		acumulado += v.entradas - v.saidas;
		return {
			dia,
			entradasCents: v.entradas,
			saidasCents: v.saidas,
			acumuladoCents: acumulado,
		};
	});
}

/**
 * O primeiro dia em que o acumulado fica negativo.
 *
 * É o único número da projeção que muda uma decisão: saber que o caixa vira no
 * dia 14 é diferente de olhar trinta linhas e concluir a mesma coisa três
 * minutos depois.
 */
export function primeiroDiaNegativo(projecao: readonly DiaProjetado[]): DiaProjetado | null {
	return projecao.find((d) => d.acumuladoCents < 0) ?? null;
}

export function fraseDaProjecao(projecao: readonly DiaProjetado[]): string {
	if (projecao.length === 0) return "Nada previsto.";

	const negativo = primeiroDiaNegativo(projecao);
	const fim = projecao[projecao.length - 1] as DiaProjetado;
	const entradas = projecao.reduce((s, d) => s + d.entradasCents, 0);
	const saidas = projecao.reduce((s, d) => s + d.saidasCents, 0);

	const conta = `${emReais(entradas)} a receber menos ${emReais(saidas)} a pagar = ${emReais(
		fim.acumuladoCents,
	)} ao fim do período.`;

	if (!negativo) return conta;
	return `${conta} O caixa fica negativo em ${formatarDia(negativo.dia)}.`;
}

function somarDias(d: Date, n: number): Date {
	const x = new Date(d);
	x.setUTCDate(x.getUTCDate() + n);
	return x;
}

function diaIso(d: Date): string {
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
		.toISOString()
		.slice(0, 10);
}

function formatarDia(iso: string): string {
	const [ano, mes, dia] = iso.split("-");
	return `${dia}/${mes}/${ano}`;
}
