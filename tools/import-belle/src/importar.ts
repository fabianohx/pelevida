import {
	contemTermoSensivel,
	lerAtendimentos,
	lerVendasDoBelle,
	montarRelatorio,
	type RelatorioDeConferencia,
	relatorioEmTexto,
} from "@pelevia/core";
import { gravarImportacao, withTenant } from "@pelevia/tenancy";
import { lerPlanilha } from "./planilha";

/**
 * A importação do Belle.
 *
 * Aqui só entra leitura de arquivo e montagem do relatório. A escrita é de
 * `packages/tenancy` — regra 1 do projeto, e a razão dela é exatamente esta:
 * uma ferramenta de uso raro é onde alguém abriria uma conexão "só desta vez".
 *
 * Roda **dentro de uma transação só**: ou a clínica inteira entra, ou nada
 * entra. Se falhar depois disso, a recuperação é derrubar o schema e
 * provisionar de novo.
 */

export interface Entradas {
	atendimentos: string;
	vendas: string;
}

export interface Resultado {
	relatorio: RelatorioDeConferencia;
	texto: string;
}

export async function importar(tenantId: string, e: Entradas): Promise<Resultado> {
	const atendimentos = lerAtendimentos(lerPlanilha(e.atendimentos));
	const vendas = lerVendasDoBelle(lerPlanilha(e.vendas));

	const relatorio = montarRelatorio(
		atendimentos.linhas,
		vendas.linhas,
		atendimentos.ignoradas + vendas.ignoradas,
		contemTermoSensivel,
	);

	await withTenant(tenantId, (tx) =>
		gravarImportacao(tx, {
			atendimentos: atendimentos.linhas,
			vendas: vendas.linhas,
			relatorio,
		}),
	);

	return { relatorio, texto: relatorioEmTexto(relatorio) };
}
