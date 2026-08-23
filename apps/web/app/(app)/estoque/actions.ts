"use server";

import { comClinica } from "@pelevia/app-kit";
import { lerPlanilha } from "@pelevia/core";
import { ajustar, entradaDeEstoque, lerProdutos, type TenantTx } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * O que a tela de estoque escreve: entrada, ajuste e importação.
 *
 * Não há "editar lote" nem "apagar lote". Quantidade errada se corrige com
 * ajuste, que exige nota — editar o número faria o furo desaparecer sem
 * ninguém saber que existiu.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
	/** Problemas por linha da planilha, para a tela mostrar onde. */
	problemas?: Array<{ linha: number; coluna: string; mensagem: string }>;
}

export async function registrarEntrada(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const productId = String(form.get("productId") ?? "");
	const codigo = String(form.get("codigo") ?? "").trim();
	const quantidade = Number(String(form.get("quantidade") ?? "").replace(",", "."));
	const validade = String(form.get("validade") ?? "").trim();
	const custo = String(form.get("custo") ?? "").trim();

	if (!productId) return { erro: "Escolha o produto." };
	if (codigo === "") return { erro: "Informe o número do lote." };
	if (!Number.isFinite(quantidade) || quantidade <= 0) {
		return { erro: "A quantidade precisa ser maior que zero." };
	}

	await comClinica("finance.write", (tx) =>
		entradaDeEstoque(tx, {
			productId,
			codigo,
			venceEm: validade === "" ? null : new Date(`${validade}T00:00:00Z`),
			quantidade,
			custoUnitarioCents: custo === "" ? null : Math.round(Number(custo.replace(",", ".")) * 100),
		}),
	);

	revalidatePath("/estoque");
	return { feito: "Entrada registrada." };
}

export async function registrarAjuste(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const lotId = String(form.get("lotId") ?? "");
	const quantidade = Number(String(form.get("quantidade") ?? "").replace(",", "."));
	const nota = String(form.get("nota") ?? "").trim();

	if (!lotId) return { erro: "Lote não informado." };
	if (!Number.isFinite(quantidade) || quantidade === 0) {
		return { erro: "Informe quanto entra ou sai. Use número negativo para baixa." };
	}
	/**
	 * A nota é obrigatória. Contagem que sobe sem motivo é a forma normal de um
	 * furo de estoque desaparecer.
	 */
	if (nota.length < 3) return { erro: "Diga o motivo do ajuste." };

	await comClinica("finance.write", (tx) => ajustar(tx, lotId, quantidade, nota));
	revalidatePath("/estoque");
	return { feito: "Ajuste registrado." };
}

/**
 * Importa a planilha do fornecedor.
 *
 * Grava o que deu para ler e devolve os problemas. Recusar cem linhas por causa
 * de uma é o comportamento que faz a pessoa desistir e digitar tudo à mão.
 *
 * O produto é casado **pelo nome**, e nome que não existe vira problema em vez
 * de produto novo: criar cadastro a partir de planilha enche a lista de
 * duplicata com grafia diferente.
 */
export async function importarPlanilha(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const arquivo = form.get("planilha");
	if (!(arquivo instanceof File) || arquivo.size === 0) {
		return { erro: "Escolha o arquivo." };
	}

	const { linhas, erros } = lerPlanilha(await arquivo.text());
	if (linhas.length === 0) {
		return {
			erro: erros.length > 0 ? "Nada foi importado." : "A planilha está vazia.",
			problemas: erros,
		};
	}

	const problemas = [...erros];
	const gravadas = await comClinica("finance.write", async (tx: TenantTx) => {
		const catalogo = await produtosPorNome(tx);
		let n = 0;

		for (const l of linhas) {
			const productId = catalogo.get(l.produto.toLowerCase());
			if (!productId) {
				problemas.push({
					linha: l.linha,
					coluna: "produto",
					mensagem: `"${l.produto}" não está no cadastro de produtos.`,
				});
				continue;
			}
			await entradaDeEstoque(tx, {
				productId,
				codigo: l.lote,
				venceEm: l.validade === null ? null : new Date(`${l.validade}T00:00:00Z`),
				quantidade: l.quantidade,
				custoUnitarioCents: l.custoUnitarioCents,
			});
			n += 1;
		}
		return n;
	});

	revalidatePath("/estoque");
	return {
		feito: `${gravadas} ${gravadas === 1 ? "lote importado" : "lotes importados"}.`,
		problemas: problemas.length > 0 ? problemas : undefined,
	};
}

async function produtosPorNome(tx: TenantTx): Promise<Map<string, string>> {
	const mapa = new Map<string, string>();
	for (const p of await lerProdutos(tx)) mapa.set(p.nome.toLowerCase(), p.id);
	return mapa;
}
