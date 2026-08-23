import type { Linha } from "@pelevia/core";
import { readFile, utils } from "xlsx";

/**
 * A planilha vira matriz de células, e nada mais.
 *
 * `header: 1` devolve linhas cruas em vez de objetos: o cabeçalho do Belle não
 * está na primeira linha, e deixar a biblioteca adivinhar qual é daria nomes de
 * coluna `__EMPTY_3`. Quem acha o cabeçalho é `acharCabecalho`, no core, onde
 * está testado.
 *
 * `raw: false` força tudo a texto: uma data que o Excel guardou como número
 * viraria `45530` e uma que ele guardou como texto viraria `26/08/2024`. Uma
 * régua só, e ela é a do texto — que é o que a clínica vê na tela do Belle.
 */
export function lerPlanilha(caminho: string): Linha[] {
	const livro = readFile(caminho, { raw: false, cellDates: false });
	const nome = livro.SheetNames[0];
	if (!nome) throw new Error(`${caminho} não tem nenhuma aba.`);

	const aba = livro.Sheets[nome];
	if (!aba) throw new Error(`${caminho}: aba "${nome}" vazia.`);

	return utils.sheet_to_json<Linha>(aba, { header: 1, blankrows: false, defval: null });
}
