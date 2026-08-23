import type { Lote } from "./estoque";

/**
 * Importar e exportar estoque em planilha.
 *
 * Exportação é **livre e sem pedir nada**: a clínica que não consegue tirar os
 * próprios dados está presa, e estar preso é o motivo pelo qual ela está
 * trocando de sistema agora.
 *
 * A importação aceita o formato que a nota do fornecedor produz, que é CSV com
 * ponto e vírgula e vírgula decimal — o que o Excel brasileiro salva. Exigir
 * ponto decimal seria exigir que alguém edite a planilha antes de subir, e
 * quem edita erra.
 */

export const COLUNAS = ["produto", "lote", "validade", "quantidade", "custo_unitario"] as const;

export interface LinhaDaPlanilha {
	linha: number;
	produto: string;
	lote: string;
	/** `YYYY-MM-DD`, ou nulo quando o insumo não vence. */
	validade: string | null;
	quantidade: number;
	custoUnitarioCents: number | null;
}

export interface ErroDaPlanilha {
	linha: number;
	coluna: string;
	mensagem: string;
}

export interface LeituraDaPlanilha {
	linhas: LinhaDaPlanilha[];
	erros: ErroDaPlanilha[];
}

/**
 * Lê o CSV.
 *
 * **Nunca falha inteiro.** Devolve o que deu para ler e a lista de problemas,
 * porque recusar cem linhas por causa de uma é o comportamento que faz a
 * pessoa desistir da importação e digitar tudo à mão.
 */
export function lerPlanilha(texto: string): LeituraDaPlanilha {
	const linhas: LinhaDaPlanilha[] = [];
	const erros: ErroDaPlanilha[] = [];

	const cruas = texto
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l !== "");
	if (cruas.length === 0) return { linhas, erros };

	const separador = (cruas[0] as string).includes(";") ? ";" : ",";
	const cabecalho = partir(cruas[0] as string, separador).map((c) =>
		c.toLowerCase().replace(/\s+/g, "_"),
	);

	for (const obrigatoria of ["produto", "lote", "quantidade"]) {
		if (!cabecalho.includes(obrigatoria)) {
			erros.push({
				linha: 1,
				coluna: obrigatoria,
				mensagem: `A planilha precisa de uma coluna "${obrigatoria}".`,
			});
		}
	}
	if (erros.length > 0) return { linhas, erros };

	const indice = (nome: string) => cabecalho.indexOf(nome);

	for (let i = 1; i < cruas.length; i++) {
		const numero = i + 1;
		const campos = partir(cruas[i] as string, separador);
		const pegar = (nome: string): string => {
			const j = indice(nome);
			return j === -1 ? "" : (campos[j] ?? "").trim();
		};

		const produto = pegar("produto");
		const lote = pegar("lote");
		if (produto === "" || lote === "") {
			erros.push({
				linha: numero,
				coluna: produto === "" ? "produto" : "lote",
				mensagem: "Campo obrigatório vazio.",
			});
			continue;
		}

		const quantidade = numeroBr(pegar("quantidade"));
		if (quantidade === null || quantidade <= 0) {
			erros.push({
				linha: numero,
				coluna: "quantidade",
				mensagem: `"${pegar("quantidade")}" não é uma quantidade.`,
			});
			continue;
		}

		const validadeCrua = pegar("validade");
		const validade = validadeCrua === "" ? null : dataBr(validadeCrua);
		if (validadeCrua !== "" && validade === null) {
			erros.push({
				linha: numero,
				coluna: "validade",
				mensagem: `"${validadeCrua}" não é uma data. Use 31/12/2027 ou 2027-12-31.`,
			});
			continue;
		}

		const custoCru = pegar("custo_unitario");
		const custo = custoCru === "" ? null : numeroBr(custoCru);
		if (custoCru !== "" && custo === null) {
			erros.push({
				linha: numero,
				coluna: "custo_unitario",
				mensagem: `"${custoCru}" não é um valor.`,
			});
			continue;
		}

		linhas.push({
			linha: numero,
			produto,
			lote,
			validade,
			quantidade,
			custoUnitarioCents: custo === null ? null : Math.round(custo * 100),
		});
	}

	return { linhas, erros };
}

/**
 * Campos separados, respeitando aspas.
 *
 * Nome de produto com vírgula dentro existe — "Ácido hialurônico, 1ml" — e sem
 * tratar aspas ele quebraria a linha em duas colunas e o resto desalinharia.
 */
function partir(linha: string, separador: string): string[] {
	const campos: string[] = [];
	let atual = "";
	let dentroDeAspas = false;

	for (let i = 0; i < linha.length; i++) {
		const c = linha[i];
		if (c === '"') {
			if (dentroDeAspas && linha[i + 1] === '"') {
				atual += '"';
				i += 1;
			} else {
				dentroDeAspas = !dentroDeAspas;
			}
		} else if (c === separador && !dentroDeAspas) {
			campos.push(atual);
			atual = "";
		} else {
			atual += c;
		}
	}
	campos.push(atual);
	return campos;
}

/** "1.234,5" e "1234.5" viram 1234.5. Vazio e lixo viram nulo. */
function numeroBr(texto: string): number | null {
	const t = texto.trim();
	if (t === "") return null;
	const normalizado = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
	const n = Number(normalizado);
	return Number.isFinite(n) ? n : null;
}

/** Aceita `31/12/2027` e `2027-12-31`. Devolve sempre `YYYY-MM-DD`. */
function dataBr(texto: string): string | null {
	const t = texto.trim();

	const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
	if (iso) return valida(t) ? t : null;

	const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
	if (br) {
		const montada = `${br[3]}-${(br[2] as string).padStart(2, "0")}-${(br[1] as string).padStart(2, "0")}`;
		return valida(montada) ? montada : null;
	}
	return null;
}

/**
 * `Date.parse` aceita 31 de fevereiro e devolve 3 de março. A ida e volta é o
 * que pega — uma validade digitada errada virando outra data é pior que um
 * erro na tela.
 */
function valida(iso: string): boolean {
	const d = new Date(`${iso}T12:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/**
 * O CSV de saída.
 *
 * Ponto e vírgula e vírgula decimal, para abrir no Excel brasileiro com dois
 * cliques. Um export que precisa de importação assistida não é um export
 * livre.
 */
export function gerarPlanilha(lotes: readonly Lote[]): string {
	const linhas = [COLUNAS.join(";")];

	for (const l of lotes) {
		linhas.push(
			[
				aspas(l.produto),
				aspas(l.codigo),
				l.venceEm ? formatarData(l.venceEm) : "",
				String(l.quantidade).replace(".", ","),
				l.custoUnitarioCents === null
					? ""
					: (l.custoUnitarioCents / 100).toFixed(2).replace(".", ","),
			].join(";"),
		);
	}
	return `${linhas.join("\n")}\n`;
}

function aspas(texto: string): string {
	return /[";\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function formatarData(d: Date): string {
	const dia = String(d.getUTCDate()).padStart(2, "0");
	const mes = String(d.getUTCMonth() + 1).padStart(2, "0");
	return `${dia}/${mes}/${d.getUTCFullYear()}`;
}
