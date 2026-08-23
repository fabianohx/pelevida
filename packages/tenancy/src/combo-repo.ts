import type { ComboValidado, ItemDoCombo, SituacaoDoCombo } from "@pelevia/core";
import { calcularVenda, itensDaVendaDoCombo, planejarBaixa } from "@pelevia/core";
import { sql } from "kysely";
import { baixar, lerLotes } from "./estoque-repo";
import { criarPacotesDaVenda } from "./pacote-repo";
import type { TenantTx } from "./session";
import { gravarVenda } from "./venda-repo";

/**
 * Pacotes promocionais contra o banco.
 *
 * A venda de um combo é **uma transação**: a venda, os pacotes de sessão e a
 * baixa de estoque. Em passos separados, a cliente paga e sai sem as sessões
 * quando o segundo passo falha — e ninguém descobre até ela voltar.
 */

export async function criarCombo(tx: TenantTx, c: ComboValidado): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into bundles (name, price_cents, validity_days, status, highlight)
		values (${c.nome}, ${c.precoCents}, ${c.validadeDias}, ${c.situacao}, ${c.destaque})
		returning id
	`.execute(tx);

	const bundleId = rows[0]?.id as string;
	for (const i of c.itens) {
		await sql`
			insert into bundle_items (bundle_id, kind, service_id, product_id, quantity, list_cents)
			values (${bundleId}, ${i.especie}, ${i.serviceId}, ${i.productId},
			        ${i.quantidade}, ${i.tabelaCents})
		`.execute(tx);
	}
	return bundleId;
}

export interface ComboNaVitrine {
	id: string;
	nome: string;
	precoCents: number;
	somaDasPartesCents: number;
	economiaCents: number;
	validadeDias: number | null;
	destaque: boolean;
	itens: number;
}

/**
 * A vitrine do caixa.
 *
 * Lê `bundles_at_register`, que já exclui rascunho e aposentado. Rascunho
 * invisível é critério da tarefa, e a view é o que impede a próxima tela de
 * esquecer o filtro e vender um preço que ainda estava sendo pensado.
 */
export async function lerVitrine(tx: TenantTx): Promise<ComboNaVitrine[]> {
	const { rows } = await sql<{
		id: string;
		name: string;
		price_cents: string;
		list_total_cents: string;
		savings_cents: string;
		validity_days: number | null;
		highlight: boolean;
		item_count: number;
	}>`
		select id, name, price_cents, list_total_cents, savings_cents,
		       validity_days, highlight, item_count
		from bundles_at_register
		order by highlight desc, savings_cents desc
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.name,
		precoCents: Number(r.price_cents),
		somaDasPartesCents: Number(r.list_total_cents),
		economiaCents: Number(r.savings_cents),
		validadeDias: r.validity_days,
		destaque: r.highlight,
		itens: r.item_count,
	}));
}

/** O combo inteiro, para revalidar antes de vender. */
export async function lerCombo(tx: TenantTx, bundleId: string): Promise<ComboValidado | null> {
	const cab = await sql<{
		name: string;
		price_cents: string;
		validity_days: number | null;
		status: SituacaoDoCombo;
		highlight: boolean;
	}>`
		select name, price_cents, validity_days, status, highlight from bundles where id = ${bundleId}
	`.execute(tx);
	const b = cab.rows[0];
	if (!b) return null;

	const { rows } = await sql<{
		kind: "service" | "product";
		service_id: string | null;
		product_id: string | null;
		quantity: number;
		list_cents: string;
		descricao: string;
	}>`
		select i.kind, i.service_id, i.product_id, i.quantity, i.list_cents,
		       coalesce(s.display_name, s.name, p.name) as descricao
		from bundle_items i
		left join services s on s.id = i.service_id
		left join products p on p.id = i.product_id
		where i.bundle_id = ${bundleId}
		order by i.kind, descricao
	`.execute(tx);

	const itens: ItemDoCombo[] = rows.map((r) => ({
		especie: r.kind,
		serviceId: r.service_id,
		productId: r.product_id,
		descricao: r.descricao,
		quantidade: r.quantity,
		tabelaCents: Number(r.list_cents),
	}));

	const soma = itens.reduce((s, i) => s + i.tabelaCents * i.quantidade, 0);
	return {
		nome: b.name,
		precoCents: Number(b.price_cents),
		validadeDias: b.validity_days,
		situacao: b.status,
		destaque: b.highlight,
		itens,
		somaDasPartesCents: soma,
		economiaCents: soma - Number(b.price_cents),
	};
}

export type ResultadoDaVendaDeCombo =
	| { ok: true; saleId: string; pacotes: string[]; liquidoCents: number }
	| { ok: false; motivo: "nao_esta_a_venda" | "sem_estoque" | "invalido"; mensagem: string };

/**
 * Vende um combo: venda, pacotes e baixa de estoque, numa transação.
 *
 * A situação é conferida aqui de novo, e não só na vitrine: entre a tela
 * carregar e a recepção clicar, alguém pode ter aposentado o combo. Confiar no
 * que a tela mandou é vender um preço que a clínica já tirou do ar.
 */
export async function venderCombo(
	tx: TenantTx,
	bundleId: string,
	clientId: string,
	soldBy: string | null,
	agora: Date,
): Promise<ResultadoDaVendaDeCombo> {
	const combo = await lerCombo(tx, bundleId);
	if (!combo) {
		return { ok: false, motivo: "nao_esta_a_venda", mensagem: "Pacote não encontrado." };
	}
	if (combo.situacao !== "active") {
		return {
			ok: false,
			motivo: "nao_esta_a_venda",
			mensagem: "Esse pacote não está mais à venda.",
		};
	}

	const itens = itensDaVendaDoCombo(combo);
	const calculada = calcularVenda({ itens, descontoGeralCents: 0 });
	if (!calculada.ok) {
		return {
			ok: false,
			motivo: "invalido",
			mensagem: calculada.recusas.map((r) => r.mensagem).join(" "),
		};
	}

	/**
	 * O estoque é conferido **antes** de gravar a venda. Gravar e depois
	 * descobrir que falta produto obriga a desfazer, e desfazer venda é o
	 * caminho que a Task 19 fechou de propósito.
	 */
	const lotes = await lerLotes(tx);
	const baixas = [];
	for (const i of itens) {
		if (i.especie !== "product" || !i.productId) continue;
		const plano = planejarBaixa(lotes, i.productId, i.quantidade, agora);
		if (!plano.ok) {
			return { ok: false, motivo: "sem_estoque", mensagem: `${i.descricao}: ${plano.mensagem}` };
		}
		baixas.push(...plano.baixas);
	}

	const saleId = await gravarVenda(tx, {
		clientId,
		soldBy,
		soldAt: agora,
		venda: calculada.venda,
		status: "confirmed",
	});
	await sql`update sales set bundle_id = ${bundleId} where id = ${saleId}`.execute(tx);

	const pacotes = await criarPacotesDaVenda(
		tx,
		clientId,
		itens
			.filter((i) => i.especie === "package" && i.serviceId && i.sessoes)
			.map((i) => ({ serviceId: i.serviceId as string, sessoes: i.sessoes as number })),
		combo.validadeDias,
	);

	const baixou = await baixar(tx, baixas, { venda: saleId });
	if (!baixou.baixou) {
		/**
		 * Só chega aqui se o estoque mudou entre a conferência e a baixa. A
		 * exceção derruba a transação inteira — venda, pacotes e tudo —, que é
		 * o comportamento certo: metade de um combo vendido é pior que nenhum.
		 */
		throw new Error("O estoque mudou durante a venda. Tente de novo.");
	}

	return { ok: true, saleId, pacotes, liquidoCents: calculada.venda.liquidoCents };
}
