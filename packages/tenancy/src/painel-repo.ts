import type { WidgetNoPainel } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O painel da clínica contra o banco.
 *
 * Guarda **qual** gráfico e em que ordem — nunca o que ele calcula. A conta
 * está em código, e é essa fronteira que separa um painel configurável de um
 * construtor de fórmulas.
 */

export async function lerPainel(tx: TenantTx): Promise<WidgetNoPainel[]> {
	const { rows } = await sql<{
		catalog_id: string;
		position: number;
		grouping: string;
		period: string;
	}>`
		select catalog_id, position, grouping, period
		from dashboard_widgets order by position
	`.execute(tx);

	return rows.map((r) => ({
		id: r.catalog_id,
		posicao: r.position,
		agrupamento: r.grouping as WidgetNoPainel["agrupamento"],
		janela: r.period as WidgetNoPainel["janela"],
	}));
}

/**
 * Grava o painel inteiro, de uma vez.
 *
 * Apaga e reinsere na mesma transação em vez de casar linha a linha. A tabela
 * tem cinco linhas no pior caso, e reordenar com `update` esbarraria na
 * restrição de posição única no meio do caminho — dois widgets trocando de
 * lugar passam pelo mesmo número.
 */
export async function gravarPainel(
	tx: TenantTx,
	widgets: readonly WidgetNoPainel[],
): Promise<void> {
	await sql`delete from dashboard_widgets`.execute(tx);

	for (const [i, w] of widgets.entries()) {
		await sql`
			insert into dashboard_widgets (catalog_id, position, grouping, period)
			values (${w.id}, ${i}, ${w.agrupamento}, ${w.janela})
		`.execute(tx);
	}
}
