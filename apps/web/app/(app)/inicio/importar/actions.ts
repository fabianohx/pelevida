"use server";

import { comClinica } from "@pelevia/app-kit";
import type { Linha } from "@pelevia/core";
import {
	arquivosNecessarios,
	contemTermoSensivel,
	type EscopoDaImportacao,
	escopoVazio,
	fecharEscopo,
	lerAtendimentos,
	lerVendasDoBelle,
	montarRelatorio,
	OBJETOS_IMPORTAVEIS,
	type ResultadoDaSincronizacao,
} from "@pelevia/core";
import { registrarImportacao, sincronizarImportacao } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { read, utils } from "xlsx";

/**
 * Trazer o Belle para cá, e poder trazer de novo.
 *
 * ## Por que não tem chave de API
 *
 * O Belle **não expõe API de leitura**. Todas as integrações dele são de
 * entrada — Markkit, Pluga/Facebook Leads, RD Station, WooCommerce — e servem
 * para receber lead, não para devolver cliente, agenda ou venda. Conferido na
 * central de ajuda deles em agosto de 2026. A `BELLE_API_KEY` que existe na
 * conta não abre endpoint de consulta.
 *
 * O que sai de lá é Excel, pela própria tela do Belle. Então é Excel que entra
 * aqui. O resto do desenho é o que foi pedido e é o que importa: escolher o que
 * trazer, dar play, e ver o que foi criado e o que foi atualizado.
 *
 * No dia em que houver API, o que muda é esta função — de `lerPlanilha` para
 * `buscarNoBelle`. Tudo depois disto, do escopo ao placar, continua igual.
 */

export interface EstadoDaImportacao {
	resultado?: ResultadoDaSincronizacao;
	erro?: string;
}

/** Uma planilha do Belle vem com cabeçalho no meio, então lemos tudo cru. */
async function planilhaDe(arquivo: File): Promise<Linha[]> {
	const wb = read(await arquivo.arrayBuffer(), { type: "array" });
	const nome = wb.SheetNames[0];
	const aba = nome ? wb.Sheets[nome] : undefined;
	if (!aba) throw new PlanilhaInvalida(arquivo.name, "a pasta de trabalho está vazia");
	return utils.sheet_to_json<Linha>(aba, { header: 1, raw: false, defval: null });
}

export async function importarDoBelle(
	_e: EstadoDaImportacao,
	form: FormData,
): Promise<EstadoDaImportacao> {
	const pedido: Partial<EscopoDaImportacao> = {};
	for (const o of OBJETOS_IMPORTAVEIS) pedido[o] = form.get(o) === "on";

	const escopo = fecharEscopo(pedido);
	if (escopoVazio(escopo)) return { erro: "Marque pelo menos uma coisa para trazer." };

	const precisa = arquivosNecessarios(escopo);
	const fAtendimentos = form.get("atendimentosXlsx");
	const fVendas = form.get("vendasXlsx");

	if (precisa.atendimentos && !(fAtendimentos instanceof File && fAtendimentos.size > 0)) {
		return {
			erro: "Falta o Relatório de Atendimentos. É de lá que saem serviços e profissionais.",
		};
	}
	if (precisa.vendas && !(fVendas instanceof File && fVendas.size > 0)) {
		return { erro: "Falta o Demonstrativo de Vendas." };
	}

	try {
		/**
		 * A leitura e a montagem do relatório acontecem **fora** da transação. Ler
		 * um Excel de vinte mil linhas leva segundos, e segurar a transação aberta
		 * enquanto isso é como um pool de conexões acaba.
		 */
		const atendimentos =
			fAtendimentos instanceof File && fAtendimentos.size > 0
				? lerAtendimentos(await planilhaDe(fAtendimentos))
				: { linhas: [], ignoradas: 0 };
		const vendas =
			fVendas instanceof File && fVendas.size > 0
				? lerVendasDoBelle(await planilhaDe(fVendas))
				: { linhas: [], ignoradas: 0 };

		const relatorio = montarRelatorio(
			atendimentos.linhas,
			vendas.linhas,
			atendimentos.ignoradas + vendas.ignoradas,
			contemTermoSensivel,
		);

		const resultado = await comClinica("registry.write", async (tx) => {
			const r = await sincronizarImportacao(
				tx,
				{ atendimentos: atendimentos.linhas, vendas: vendas.linhas, relatorio },
				escopo,
			);
			/**
			 * Na mesma transação: um registro que sobrevive a uma importação
			 * desfeita diria que a clínica tem mil clientes que ela não tem.
			 */
			await registrarImportacao(tx, { escopo, desfecho: "ok", contagens: r });
			return r;
		});

		revalidatePath("/clientes");
		revalidatePath("/agenda");
		revalidatePath("/relatorios");

		return { resultado };
	} catch (e) {
		if (e instanceof PlanilhaInvalida) return { erro: e.message };
		/**
		 * O erro do leitor de planilha é legível — "Não achei o cabeçalho do
		 * relatório de atendimentos" — e é exatamente o que a clínica precisa ver
		 * quando exportou o relatório errado. Repassar é melhor que traduzir para
		 * "falha ao importar".
		 */
		const m = e instanceof Error ? e.message : String(e);
		return { erro: `${m} Confira se exportou o relatório certo, em Excel.` };
	}
}

class PlanilhaInvalida extends Error {
	constructor(arquivo: string, porque: string) {
		super(`Não consegui ler ${arquivo}: ${porque}.`);
	}
}
