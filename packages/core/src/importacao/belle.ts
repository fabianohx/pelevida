/**
 * A leitura dos exports do Belle.
 *
 * Cada função aqui resolve uma manha que o protótipo em Python já tinha
 * resolvido, e nenhuma delas é óbvia olhando a planilha uma vez:
 *
 * - a data vem `%d/%m/%Y`, e `new Date("02/09/2024")` lê como 9 de fevereiro;
 * - o dinheiro vem `1.234,56`, e `parseFloat` para no ponto e devolve `1`;
 * - o nome vem `14648261-JAKELINE ...`, com o código do cadastro grudado;
 * - a mesma pessoa aparece com e sem acento, e a chave tem que ignorar os dois;
 * - a situação traz várias etiquetas juntas, separadas por vírgula, e basta
 *   **uma** delas não ser venda para a linha não ser receita.
 *
 * Puro e testado, porque é aqui que uma migração de clínica inteira dá errado
 * em silêncio: uma data lida ao contrário não estoura, ela só põe a cliente no
 * mês errado.
 */

/** As etiquetas que tiram a linha da receita. Uma basta. */
import { toE164BR } from "../registry/telefone";

export const NAO_E_VENDA = ["Cancelado", "Suspenso", "Desmarcado", "Marcado", "Em Aberto"] as const;

const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/**
 * `02/09/2024` é 2 de setembro.
 *
 * Devolve `YYYY-MM-DD` e não `Date`: um `Date` carregaria fuso, e a data de uma
 * planilha não tem fuso — tem dia. Converter para instante aqui é como um
 * atendimento do dia 1º vira do dia 31 do mês anterior.
 */
export function dataBR(v: unknown): string | null {
	const s = String(v ?? "").trim();
	const m = s.match(DATA_BR);
	if (!m) return null;

	const [, dia, mes, ano] = m as unknown as [string, string, string, string];
	const d = Number(dia);
	const mm = Number(mes);

	/** 31 de fevereiro não existe, e o Belle já exportou coisa pior. */
	const teste = new Date(Date.UTC(Number(ano), mm - 1, d));
	if (teste.getUTCMonth() !== mm - 1 || teste.getUTCDate() !== d) return null;

	return `${ano}-${mes}-${dia}`;
}

/**
 * `1.234,56` vira `123456` centavos.
 *
 * Em centavos e por string, nunca por `parseFloat`: `1234.56 * 100` é
 * `123455.99999999999` em ponto flutuante, e o relatório do mês fecha com um
 * centavo de diferença que ninguém acha.
 */
export function dinheiroBR(v: unknown): number | null {
	const s = String(v ?? "")
		.replace(/R\$/g, "")
		.replace(/\s/g, "")
		.trim();
	if (s === "" || s === "-") return null;

	const negativo = s.startsWith("-") || (s.startsWith("(") && s.endsWith(")"));
	const limpo = s.replace(/[-()]/g, "");
	if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(limpo)) return null;

	const [inteiro, decimal = ""] = limpo.replace(/\./g, "").split(",");
	const centavos = Number(inteiro) * 100 + Number(decimal.padEnd(2, "0").slice(0, 2));
	return negativo ? -centavos : centavos;
}

/**
 * `14648261-JAKELINE HADASSA` vira código e nome.
 *
 * Corta no **primeiro** hífen. Nome com hífen existe — "Ana-Clara" — e cortar
 * no último devolveria "Clara".
 */
export function codigoENome(v: unknown): { codigo: string | null; nome: string } {
	const s = String(v ?? "").trim();
	const i = s.indexOf("-");
	if (i < 0) return { codigo: null, nome: s };

	const codigo = s.slice(0, i).trim();
	/** Só é código se for só dígito: "CRÉDITO ITAÚ 1X - Visa" não é cliente. */
	if (!/^\d+$/.test(codigo)) return { codigo: null, nome: s };

	return { codigo, nome: s.slice(i + 1).trim() };
}

/**
 * A chave de junção entre as três planilhas.
 *
 * Sem acento, maiúsculo, espaço colapsado. As três planilhas escrevem o mesmo
 * nome de jeitos diferentes, e é por esta chave que um atendimento encontra a
 * venda da mesma pessoa.
 */
export function chaveDoNome(v: unknown): string {
	return String(v ?? "")
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toUpperCase()
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * A linha conta como receita?
 *
 * A situação vem com várias etiquetas separadas por vírgula
 * (`"Plano - Aprovado, Produto - Fechado"`), e **uma** etiqueta de não-venda
 * derruba a linha inteira. É a régua do protótipo, e é conservadora de
 * propósito: contar a mais infla a receita de estreia da clínica no sistema
 * novo, que é o número que ela vai usar para julgar se o sistema funciona.
 */
export function contaComoVenda(situacao: unknown): boolean {
	const s = String(situacao ?? "");
	if (s.trim() === "") return false;
	return !NAO_E_VENDA.some((n) => s.includes(n));
}

/** Os serviços de uma venda, que vêm juntos numa célula só. */
export function servicosDaVenda(v: unknown): string[] {
	return String(v ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter((s) => s !== "");
}

// ── a leitura da planilha ─────────────────────────────────────────────

export type Celula = string | number | null;
export type Linha = Celula[];

/**
 * Acha a linha de cabeçalho.
 *
 * As planilhas do Belle começam com o título do relatório e às vezes trazem
 * linhas de total antes dos dados. Procurar o cabeçalho pelas colunas
 * conhecidas é mais firme que "pule duas linhas" — que quebra silenciosamente
 * na versão seguinte do relatório.
 */
export function acharCabecalho(linhas: readonly Linha[], esperadas: readonly string[]): number {
	for (let i = 0; i < Math.min(linhas.length, 20); i++) {
		const celulas = (linhas[i] ?? []).map((c) => chaveDoNome(c));
		if (esperadas.every((e) => celulas.includes(chaveDoNome(e)))) return i;
	}
	return -1;
}

export interface AtendimentoImportado {
	/**
	 * O `ID` do Belle. É o que permite reimportar sem duplicar.
	 *
	 * `null` quando a planilha é antiga e não trazia a coluna. Linha sem
	 * identificador não é rejeitada — ela entra na primeira importação e fica de
	 * fora das seguintes, o que é melhor que duplicar e melhor que recusar a
	 * planilha inteira por causa dela.
	 */
	id: string | null;
	/** O código do cadastro no Belle, quando o nome vem prefixado. */
	clienteCodigo: string | null;
	dia: string;
	hora: string | null;
	cliente: string;
	chave: string;
	servico: string;
	profissional: string;
	status: string;
	telefone: string | null;
}

const COLUNAS_ATENDIMENTO = ["ID", "Data", "Cliente", "Serviço", "Profissional", "Status"];

export function lerAtendimentos(linhas: readonly Linha[]): {
	linhas: AtendimentoImportado[];
	ignoradas: number;
} {
	const cab = acharCabecalho(linhas, COLUNAS_ATENDIMENTO);
	if (cab < 0) throw new Error("Não achei o cabeçalho do relatório de atendimentos.");

	const col = mapaDeColunas(linhas[cab] as Linha);
	const fora: AtendimentoImportado[] = [];
	let ignoradas = 0;

	for (const l of linhas.slice(cab + 1)) {
		const dia = dataBR(l[col.Data ?? 1]);
		const cliente = String(l[col.Cliente ?? 3] ?? "").trim();
		/** Linha de total e linha em branco não têm data. É o filtro do protótipo. */
		if (!dia || cliente === "") {
			ignoradas += 1;
			continue;
		}

		const { codigo, nome } = codigoENome(cliente);

		fora.push({
			id: texto(l[col.ID ?? 0]),
			clienteCodigo: codigo,
			dia,
			hora: texto(l[col.Horário ?? 2]),
			/** O nome sem o código grudado. A chave de junção é sobre ele. */
			cliente: nome,
			chave: chaveDoNome(nome),
			servico: codigoENome(l[col.Serviço ?? 6]).nome,
			profissional: String(l[col.Profissional ?? 8] ?? "").trim(),
			status: String(l[col.Status ?? 12] ?? "").trim(),
			/**
			 * Normalizado **aqui**, na escrita, como o próprio `normalizePhoneBR`
			 * manda. A coluna se chama `phone_e164` e o nome é um contrato; a
			 * importação entrava com `(62)99299-6208` e nada reclamava, porque
			 * nada lia o telefone ainda.
			 *
			 * Quem reclamaria é o WhatsApp, na primeira mensagem, com
			 * `numero_invalido` — e o remetente tiraria a mensagem da fila
			 * achando que o número é ruim. Mil e trezentas mensagens perdidas por
			 * um `+55` que ninguém pôs.
			 */
			telefone: toE164BR(texto(l[col.Celular ?? 13])),
		});
	}

	return { linhas: fora, ignoradas };
}

export interface VendaImportada {
	/** O `ID Venda` do Belle. Mesmo papel do `id` do atendimento. */
	id: string | null;
	dia: string;
	clienteCodigo: string | null;
	cliente: string;
	chave: string;
	cpf: string | null;
	responsavel: string | null;
	servicos: string[];
	situacao: string;
	contaComoReceita: boolean;
	brutoCents: number;
	descontoCents: number;
	liquidoCents: number;
}

const COLUNAS_VENDA = ["ID Venda", "Cliente", "Origem", "Valor Líquido"];

export function lerVendas(linhas: readonly Linha[]): {
	linhas: VendaImportada[];
	ignoradas: number;
} {
	const cab = acharCabecalho(linhas, COLUNAS_VENDA);
	if (cab < 0) throw new Error("Não achei o cabeçalho do demonstrativo de vendas.");

	const col = mapaDeColunas(linhas[cab] as Linha);
	const fora: VendaImportada[] = [];
	let ignoradas = 0;

	for (const l of linhas.slice(cab + 1)) {
		const dia = dataBR(l[col.Lançamento ?? 1]);
		const bruto = String(l[col.Cliente ?? 2] ?? "").trim();
		if (!dia || bruto === "") {
			ignoradas += 1;
			continue;
		}

		const { codigo, nome } = codigoENome(bruto);
		const situacao = String(l[col.Origem ?? 8] ?? "").trim();

		fora.push({
			id: texto(l[col["ID Venda"] ?? 0]),
			dia,
			clienteCodigo: codigo,
			cliente: nome,
			chave: chaveDoNome(nome),
			cpf: texto(l[col.CPF ?? 3]),
			responsavel: texto(l[col.Responsável ?? 5]),
			servicos: servicosDaVenda(l[col["Itens da Venda"] ?? 7]),
			situacao,
			contaComoReceita: contaComoVenda(situacao),
			brutoCents: dinheiroBR(l[col["Valor Bruto"] ?? 10]) ?? 0,
			descontoCents: dinheiroBR(l[col["Valor Desconto"] ?? 11]) ?? 0,
			liquidoCents: dinheiroBR(l[col["Valor Líquido"] ?? 12]) ?? 0,
		});
	}

	return { linhas: fora, ignoradas };
}

function mapaDeColunas(cabecalho: Linha): Record<string, number> {
	const mapa: Record<string, number> = {};
	cabecalho.forEach((c, i) => {
		const nome = String(c ?? "").trim();
		if (nome !== "") mapa[nome] = i;
	});
	return mapa;
}

function texto(v: Celula | undefined): string | null {
	const s = String(v ?? "").trim();
	return s === "" || s === "nan" ? null : s;
}

// ── a classificação de privacidade ────────────────────────────────────

/**
 * Serviço que não pode aparecer na tela de bloqueio.
 *
 * Usa a **mesma** lista que o filtro de composição — regra do projeto: uma
 * lista só. Duas listas divergem, e a que diverge é sempre a que ninguém está
 * lendo.
 *
 * A classificação é automática e **entra no relatório de conferência**. Ela
 * erra: um nome de serviço criativo passa, e um inocente é marcado à toa. O
 * erro caro é o primeiro, e é por isso que a lista pega demais — mas a clínica
 * precisa ver a lista inteira antes de confiar nela.
 */
export interface ServicoClassificado {
	nome: string;
	privacidade: "public" | "sensitive";
	/** Que termo disparou a marcação. Nulo para público. */
	motivo: string | null;
}

export function classificarServicos(
	nomes: readonly string[],
	ehSensivel: (texto: string) => boolean,
): ServicoClassificado[] {
	return [...new Set(nomes)].sort().map((nome) => ({
		nome,
		privacidade: ehSensivel(nome) ? ("sensitive" as const) : ("public" as const),
		motivo: ehSensivel(nome) ? "o nome do serviço bateu com a lista de termos sensíveis" : null,
	}));
}
