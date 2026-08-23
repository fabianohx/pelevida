import type { SituacaoDaVenda } from "./situacao";

/**
 * Uma venda no caixa: serviços, produtos e pacotes na mesma conta.
 *
 * Tudo em centavos e inteiro. Dinheiro em ponto flutuante é o erro que aparece
 * seis meses depois, num fechamento que não bate por três centavos e leva uma
 * tarde para ser explicado.
 */

export type EspecieDeItem = "service" | "product" | "package" | "membership";

export interface ItemDaVenda {
	especie: EspecieDeItem;
	serviceId: string | null;
	productId: string | null;
	descricao: string;
	quantidade: number;
	unitarioCents: number;
	/** Desconto do item, em centavos. Nunca percentual guardado. */
	descontoCents: number;
	/** Só para pacote: quantas sessões o item concede. */
	sessoes: number | null;
}

export interface VendaCalculada {
	itens: ItemComTotal[];
	brutoCents: number;
	descontoCents: number;
	liquidoCents: number;
}

export interface ItemComTotal extends ItemDaVenda {
	brutoCents: number;
	liquidoCents: number;
}

export type MotivoDeRecusaDeVenda =
	| "sem_itens"
	| "quantidade_invalida"
	| "valor_negativo"
	| "desconto_maior_que_item"
	| "desconto_total_maior_que_bruto"
	| "pacote_sem_sessoes"
	| "pacote_sem_servico";

export interface RecusaDaVenda {
	motivo: MotivoDeRecusaDeVenda;
	mensagem: string;
	/** Índice do item, quando o problema é de um item. */
	item: number | null;
}

export type ResultadoDaVenda =
	| { ok: true; venda: VendaCalculada }
	| { ok: false; recusas: RecusaDaVenda[] };

/**
 * O desconto da venda inteira, aplicado depois dos descontos de item.
 *
 * Dois níveis porque é assim que a recepção trabalha: "tira dez reais desse
 * produto" e "faz por dois mil no total" são pedidos diferentes, e colapsar os
 * dois num campo só obriga alguém a fazer a conta de cabeça.
 */
export interface PedidoDeVenda {
	itens: readonly ItemDaVenda[];
	descontoGeralCents: number;
}

export function calcularVenda(pedido: PedidoDeVenda): ResultadoDaVenda {
	const recusas: RecusaDaVenda[] = [];

	if (pedido.itens.length === 0) {
		recusas.push({ motivo: "sem_itens", mensagem: "A venda está vazia.", item: null });
	}

	const itens: ItemComTotal[] = [];
	pedido.itens.forEach((item, i) => {
		if (!Number.isInteger(item.quantidade) || item.quantidade < 1) {
			recusas.push({
				motivo: "quantidade_invalida",
				mensagem: `${item.descricao}: a quantidade precisa ser um número inteiro maior que zero.`,
				item: i,
			});
			return;
		}
		if (
			!Number.isInteger(item.unitarioCents) ||
			item.unitarioCents < 0 ||
			!Number.isInteger(item.descontoCents) ||
			item.descontoCents < 0
		) {
			recusas.push({
				motivo: "valor_negativo",
				mensagem: `${item.descricao}: valor inválido.`,
				item: i,
			});
			return;
		}

		const brutoCents = item.unitarioCents * item.quantidade;
		if (item.descontoCents > brutoCents) {
			/**
			 * Desconto maior que o item viraria linha negativa, e linha
			 * negativa numa venda é como um estorno entra escondido dentro de
			 * uma compra.
			 */
			recusas.push({
				motivo: "desconto_maior_que_item",
				mensagem: `${item.descricao}: o desconto é maior que o valor do item.`,
				item: i,
			});
			return;
		}

		if (item.especie === "package") {
			if (item.sessoes === null || item.sessoes < 1) {
				recusas.push({
					motivo: "pacote_sem_sessoes",
					mensagem: `${item.descricao}: pacote precisa dizer quantas sessões.`,
					item: i,
				});
				return;
			}
			if (!item.serviceId) {
				/** Pacote sem serviço é crédito sem lastro: ninguém sabe do quê. */
				recusas.push({
					motivo: "pacote_sem_servico",
					mensagem: `${item.descricao}: pacote precisa dizer de qual serviço.`,
					item: i,
				});
				return;
			}
		}

		itens.push({ ...item, brutoCents, liquidoCents: brutoCents - item.descontoCents });
	});

	const brutoCents = itens.reduce((s, i) => s + i.brutoCents, 0);
	const descontoDosItens = itens.reduce((s, i) => s + i.descontoCents, 0);
	const geral = pedido.descontoGeralCents;

	if (!Number.isInteger(geral) || geral < 0) {
		recusas.push({ motivo: "valor_negativo", mensagem: "Desconto inválido.", item: null });
	} else if (descontoDosItens + geral > brutoCents) {
		recusas.push({
			motivo: "desconto_total_maior_que_bruto",
			mensagem: "O desconto é maior que o valor da venda.",
			item: null,
		});
	}

	if (recusas.length > 0) return { ok: false, recusas };

	const descontoCents = descontoDosItens + geral;
	return {
		ok: true,
		venda: { itens, brutoCents, descontoCents, liquidoCents: brutoCents - descontoCents },
	};
}

/**
 * O que a venda concede em sessões de pacote.
 *
 * Sai daqui e não do repositório porque é regra, não persistência: a Task 20
 * consome estas linhas, e o teste dela não deve precisar de banco.
 */
export interface SessoesConcedidas {
	serviceId: string;
	sessoes: number;
}

export function sessoesDaVenda(venda: VendaCalculada): SessoesConcedidas[] {
	return venda.itens
		.filter((i) => i.especie === "package" && i.serviceId && i.sessoes)
		.map((i) => ({
			serviceId: i.serviceId as string,
			/** Dois pacotes iguais na mesma linha concedem o dobro. */
			sessoes: (i.sessoes as number) * i.quantidade,
		}));
}

/**
 * O que a venda tira do estoque.
 *
 * Produto sai na venda; serviço e pacote não tiram nada — o insumo do serviço
 * sai quando o atendimento é marcado como feito, que é quando ele foi de fato
 * usado.
 */
export interface BaixaDeEstoque {
	productId: string;
	quantidade: number;
}

export function baixasDaVenda(venda: VendaCalculada): BaixaDeEstoque[] {
	return venda.itens
		.filter((i) => i.especie === "product" && i.productId)
		.map((i) => ({ productId: i.productId as string, quantidade: i.quantidade }));
}

/** Centavos como a recepção lê. */
export function emReais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", {
		style: "currency",
		currency: "BRL",
	});
}

/**
 * A frase do total, com a conta à mostra.
 *
 * Mostrar só o líquido esconde o desconto, e desconto que não aparece é
 * desconto que ninguém confere no fim do dia.
 */
export function fraseDoTotal(venda: VendaCalculada): string {
	if (venda.descontoCents === 0) return emReais(venda.liquidoCents);
	return `${emReais(venda.liquidoCents)} · ${emReais(venda.brutoCents)} menos ${emReais(
		venda.descontoCents,
	)} de desconto`;
}

/** Uma venda cancelada ou suspensa não é receita. Em lugar nenhum. */
export function receitaDaVenda(venda: VendaCalculada, status: SituacaoDaVenda): number {
	return status === "confirmed" ? venda.liquidoCents : 0;
}
