/**
 * O vocabulário de situação de venda do Belle.
 *
 * Não é um status: é uma **lista** de pares `Tipo - Situação`, separados por
 * vírgula, um por espécie de item da venda. Uma venda com plano e produto vem
 * como `"Plano - Aprovado, Produto - Fechado"`. Descobrir isso lendo o export
 * real é o que impede escrever um `enum` que não casa com nada quando o
 * histórico for importado.
 */

export type TipoDeItemDoBelle = "Plano" | "Serviço" | "Produto" | "Voucher";

export type SituacaoDoItemDoBelle =
	| "Aprovado"
	| "Atendido"
	| "Fechado"
	| "Confirmado"
	| "Usado"
	| "Marcado"
	| "Em Aberto"
	| "Desmarcado"
	| "Cancelado"
	| "Suspenso";

export interface ParteDaSituacao {
	tipo: string;
	situacao: string;
}

/** Quebra `"Plano - Aprovado, Produto - Fechado"` nos seus pares. */
export function partesDaSituacao(texto: string): ParteDaSituacao[] {
	return texto
		.split(",")
		.map((p) => p.trim())
		.filter((p) => p.length > 0)
		.map((p) => {
			const corte = p.indexOf(" - ");
			if (corte === -1) return { tipo: "", situacao: p };
			return { tipo: p.slice(0, corte).trim(), situacao: p.slice(corte + 3).trim() };
		});
}

/**
 * As situações que tiram a venda da receita.
 *
 * A lista é a do protótipo (`scripts/risco_queda.py`, `NAO_VENDA`), e é
 * abrangente de propósito: `Marcado` e `Em Aberto` são venda que ainda não
 * fechou, `Cancelado` e `Suspenso` são venda desfeita, `Desmarcado` é serviço
 * que não vai acontecer. Nada disso é dinheiro na clínica.
 */
export const SITUACOES_QUE_NAO_VALEM: readonly string[] = [
	"Cancelado",
	"Suspenso",
	"Desmarcado",
	"Marcado",
	"Em Aberto",
];

/**
 * Se a venda entra na receita.
 *
 * **Basta uma parte não valer para a venda inteira sair.** É a regra do
 * protótipo, e é grosseira: uma venda de R$ 3.000 em que um único serviço foi
 * desmarcado perde os R$ 3.000 todos. Fica assim porque paridade vem primeiro;
 * ratear por item é melhoria, e melhoria não entra no commit da paridade.
 *
 * `Confirmado` **vale**, e também é herança: é serviço marcado e não prestado
 * ainda. Reconhecer receita antes da entrega é discutível e está discutido
 * aqui, não corrigido.
 */
export function vendaVale(situacao: string): boolean {
	return !SITUACOES_QUE_NAO_VALEM.some((s) => situacao.includes(s));
}

/**
 * A situação do Pelevia, que é uma só por venda.
 *
 * O sistema novo não herda a lista de pares: item tem a própria situação, e a
 * venda tem a dela. A lista existia no Belle porque lá a venda não tinha
 * situação própria.
 */
export type SituacaoDaVenda = "confirmed" | "cancelled" | "suspended";

export const SITUACOES_DA_VENDA: readonly SituacaoDaVenda[] = [
	"confirmed",
	"cancelled",
	"suspended",
];

/**
 * A única definição de "conta como receita" no sistema.
 *
 * O banco tem uma coluna gerada a partir disto e uma view que já filtra. Ter a
 * regra em três lugares é ter três regras.
 */
export function contaComoReceita(status: SituacaoDaVenda): boolean {
	return status === "confirmed";
}

/** Do vocabulário do Belle para o do Pelevia, na importação. */
export function situacaoImportada(texto: string): SituacaoDaVenda {
	const partes = partesDaSituacao(texto);
	if (partes.some((p) => p.situacao === "Cancelado")) return "cancelled";
	if (partes.some((p) => p.situacao === "Suspenso")) return "suspended";
	/**
	 * O resto do `NAO_VENDA` — `Desmarcado`, `Marcado`, `Em Aberto` — não é
	 * venda cancelada nem suspensa: é venda que não fechou. Entra como
	 * `suspended` porque o efeito no dinheiro é o mesmo e porque inventar um
	 * quarto estado só para a importação faria toda tela ter que aprendê-lo.
	 */
	if (!vendaVale(texto)) return "suspended";
	return "confirmed";
}
