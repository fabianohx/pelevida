"use server";

import { comClinica } from "@pelevia/app-kit";
import {
	calcularVenda,
	type EspecieDeItem,
	emReais,
	type ItemDaVenda,
	sessoesDaVenda,
} from "@pelevia/core";
import {
	cancelarVenda,
	criarPacotesDaVenda,
	gastarCredito,
	gravarVenda,
	lerMensalidades,
	profissionalDoUsuario,
	type TenantTx,
	venderCombo,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * O caixa escreve duas coisas: uma venda, e o cancelamento dela.
 *
 * Não há "editar venda". Uma venda registrada errado é cancelada com motivo e
 * refeita — editar faria o fechamento de ontem mudar hoje, que é a definição de
 * um relatório em que ninguém confia.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
	/** Índices dos itens recusados, para a tela marcar as linhas. */
	itensComProblema?: number[];
}

/**
 * Centavos a partir do que a recepção digita.
 *
 * Aceita "1.234,56", "1234,56" e "1234.56" porque as três aparecem. Devolve
 * `null` quando não dá para ler — e `null` vira recusa, nunca zero: um zero
 * silencioso num campo de preço é uma venda cortesia que ninguém autorizou.
 */
function centavos(bruto: unknown): number | null {
	const texto = String(bruto ?? "").trim();
	if (texto === "") return null;

	const normalizado = texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto;
	const n = Number(normalizado);
	if (!Number.isFinite(n) || n < 0) return null;
	return Math.round(n * 100);
}

function inteiro(bruto: unknown, padrao: number): number | null {
	const texto = String(bruto ?? "").trim();
	if (texto === "") return padrao;
	const n = Number(texto);
	return Number.isInteger(n) ? n : null;
}

const ESPECIES: readonly EspecieDeItem[] = ["service", "product", "package", "membership"];

export async function registrarVenda(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const clientId = String(form.get("clientId") ?? "");
	if (!clientId) return { erro: "Escolha a cliente." };

	const quantos = Number(form.get("itens") ?? 0);
	const itens: ItemDaVenda[] = [];

	for (let i = 0; i < quantos; i++) {
		const descricao = String(form.get(`item.${i}.descricao`) ?? "").trim();
		if (descricao === "") continue;

		const unitario = centavos(form.get(`item.${i}.unitario`));
		const desconto = centavos(form.get(`item.${i}.desconto`)) ?? 0;
		const quantidade = inteiro(form.get(`item.${i}.quantidade`), 1);
		const sessoes = inteiro(form.get(`item.${i}.sessoes`), 0);
		const especieBruta = String(form.get(`item.${i}.especie`) ?? "service") as EspecieDeItem;

		if (unitario === null || quantidade === null || sessoes === null) {
			return { erro: `${descricao}: valor ou quantidade inválidos.`, itensComProblema: [i] };
		}

		itens.push({
			especie: ESPECIES.includes(especieBruta) ? especieBruta : "service",
			serviceId: String(form.get(`item.${i}.serviceId`) ?? "") || null,
			productId: String(form.get(`item.${i}.productId`) ?? "") || null,
			descricao,
			quantidade,
			unitarioCents: unitario,
			descontoCents: desconto,
			sessoes: sessoes > 0 ? sessoes : null,
		});
	}

	const calculada = calcularVenda({
		itens,
		descontoGeralCents: centavos(form.get("descontoGeral")) ?? 0,
	});
	if (!calculada.ok) {
		return {
			erro: calculada.recusas.map((r) => r.mensagem).join(" "),
			itensComProblema: calculada.recusas.map((r) => r.item).filter((i): i is number => i !== null),
		};
	}

	const abatido = await comClinica("pos.sell", async (tx, ctx) => {
		const saleId = await gravarVenda(tx, {
			clientId,
			/**
			 * Quem vendeu é quem está logado, e não um campo do formulário —
			 * vendedor escolhido na tela é comissão atribuída a quem não vendeu.
			 *
			 * `null` quando quem registrou não é profissional: a recepção vende
			 * e não recebe comissão, e inventar um vendedor para preencher a
			 * coluna seria pior que deixá-la vazia.
			 */
			soldBy: await profissionalDoUsuario(tx, ctx.userId),
			soldAt: new Date(),
			venda: calculada.venda,
			status: "confirmed",
		});

		/**
		 * Os pacotes nascem na **mesma transação** da venda. Criados num
		 * segundo passo, somem quando o segundo passo falha — e a cliente
		 * pagou.
		 */
		await criarPacotesDaVenda(tx, clientId, sessoesDaVenda(calculada.venda));

		/**
		 * O crédito de mensalidade abate **depois** de a venda existir, para o
		 * gasto poder apontar para ela. Gasta o que couber e nada além: o resto
		 * a cliente paga normalmente, e a tela mostra os dois números.
		 */
		return abaterCredito(tx, clientId, calculada.venda.liquidoCents, saleId);
	});

	revalidatePath("/caixa");
	return { feito: abatido ? `Venda registrada. ${abatido}` : "Venda registrada." };
}

/**
 * Abate o crédito da mensalidade ativa, se houver.
 *
 * Gasta no máximo o valor da venda e no máximo o saldo. Não existe caminho para
 * saldo negativo — `gastarCredito` trava a linha e confere —, e o que sobra a
 * cliente paga como sempre.
 */
async function abaterCredito(
	tx: TenantTx,
	clientId: string,
	valorCents: number,
	saleId: string,
): Promise<string | null> {
	const ativa = (await lerMensalidades(tx, clientId)).find(
		(m) => m.status === "active" && m.saldoCents > 0,
	);
	if (!ativa) return null;

	const usar = Math.min(ativa.saldoCents, valorCents);
	const r = await gastarCredito(tx, ativa.id, usar, saleId);
	if (!r.gastou) return null;

	return `${emReais(usar)} do plano. Restam ${emReais(r.restanteCents)} de crédito.`;
}

export async function venderPacotePromocional(
	_anterior: Resposta,
	form: FormData,
): Promise<Resposta> {
	const bundleId = String(form.get("bundleId") ?? "");
	const clientId = String(form.get("clientId") ?? "");
	if (!bundleId) return { erro: "Pacote não informado." };
	if (!clientId) return { erro: "Escolha a cliente." };

	const r = await comClinica("pos.sell", async (tx, ctx) => {
		const venda = await venderCombo(
			tx,
			bundleId,
			clientId,
			await profissionalDoUsuario(tx, ctx.userId),
			new Date(),
		);
		if (!venda.ok) return { erro: venda.mensagem };

		/**
		 * O crédito abate no combo do mesmo jeito. `venderCombo` já devolveu o
		 * valor cobrado; abater aqui mantém uma regra só de desconto de plano
		 * para os dois caminhos de venda.
		 */
		const abatido = await abaterCredito(tx, clientId, venda.liquidoCents, venda.saleId);
		return { feito: abatido ? `Pacote vendido. ${abatido}` : "Pacote vendido." };
	});

	revalidatePath("/caixa");
	return r;
}

export async function desfazerVenda(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const saleId = String(form.get("saleId") ?? "");
	const motivo = String(form.get("motivo") ?? "").trim();

	if (!saleId) return { erro: "Venda não informada." };
	/**
	 * O motivo é obrigatório. Cancelamento sem motivo vira um buraco
	 * inexplicável no fechamento do dia, e quem procura a explicação é sempre
	 * alguém que não estava lá.
	 */
	if (motivo.length < 3) return { erro: "Diga por que está cancelando." };

	const desfeita = await comClinica("pos.sell", (tx) => cancelarVenda(tx, saleId, motivo));
	if (!desfeita) return { erro: "Essa venda já não estava ativa." };

	revalidatePath("/caixa");
	return { feito: "Venda cancelada." };
}
