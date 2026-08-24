/**
 * O que se traz do sistema antigo, e o que acontece com o que já está aqui.
 *
 * A primeira versão da importação entrava uma vez só e **recusava** rodar numa
 * clínica que já tivesse gente. Resolvia o dia da migração e mais nada: a
 * clínica continua operando no sistema antigo enquanto experimenta este, e o
 * que ela precisa é trazer de novo na semana seguinte sem virar duas clínicas.
 *
 * O que torna isso possível é guardar o **número que o sistema de origem usa**.
 * Com ele a segunda rodada encontra a linha e atualiza. Sem ele só resta
 * comparar nome, e comparar nome é como duas Marias viram uma.
 */

export const OBJETOS_IMPORTAVEIS = [
	"clientes",
	"profissionais",
	"servicos",
	"atendimentos",
	"vendas",
] as const;

export type ObjetoImportavel = (typeof OBJETOS_IMPORTAVEIS)[number];

export const ROTULO_DO_OBJETO: Record<ObjetoImportavel, string> = {
	clientes: "Clientes",
	profissionais: "Profissionais",
	servicos: "Serviços",
	atendimentos: "Atendimentos",
	vendas: "Vendas",
};

/**
 * O que cada objeto precisa que venha junto.
 *
 * Não é preferência de interface — é integridade. Um atendimento aponta para
 * cliente, profissional e serviço; trazer atendimento sem eles seria gravar
 * linha órfã ou perder a maioria delas em silêncio, que é pior.
 *
 * A tela usa esta tabela para **marcar sozinha** o que faltou, em vez de
 * recusar a combinação. Recusar obrigaria a clínica a descobrir a regra
 * tentando.
 */
export const EXIGE: Record<ObjetoImportavel, readonly ObjetoImportavel[]> = {
	clientes: [],
	profissionais: [],
	servicos: [],
	atendimentos: ["clientes", "profissionais", "servicos"],
	vendas: ["clientes"],
};

export type EscopoDaImportacao = Record<ObjetoImportavel, boolean>;

export const ESCOPO_VAZIO: EscopoDaImportacao = {
	clientes: false,
	profissionais: false,
	servicos: false,
	atendimentos: false,
	vendas: false,
};

/**
 * Fecha o escopo sobre as dependências.
 *
 * Marcar "atendimentos" liga cliente, profissional e serviço junto. Uma
 * passada basta porque nenhuma dependência tem dependência — e se um dia
 * tiver, o teste que compara o fecho com a tabela quebra antes de alguém
 * descobrir pela linha órfã.
 */
export function fecharEscopo(pedido: Partial<EscopoDaImportacao>): EscopoDaImportacao {
	const escopo: EscopoDaImportacao = { ...ESCOPO_VAZIO };

	for (const o of OBJETOS_IMPORTAVEIS) {
		if (pedido[o] !== true) continue;
		escopo[o] = true;
		for (const dep of EXIGE[o]) escopo[dep] = true;
	}
	return escopo;
}

/** O que foi ligado por dependência, e não porque alguém marcou. */
export function arrastadosPor(pedido: Partial<EscopoDaImportacao>): ObjetoImportavel[] {
	const fechado = fecharEscopo(pedido);
	return OBJETOS_IMPORTAVEIS.filter((o) => fechado[o] && pedido[o] !== true);
}

export function escopoVazio(e: EscopoDaImportacao): boolean {
	return OBJETOS_IMPORTAVEIS.every((o) => !e[o]);
}

/**
 * Quais planilhas o escopo pede.
 *
 * Profissionais e serviços saem do relatório de atendimentos — o Belle não
 * exporta os dois separadamente, eles aparecem como coluna. É por isso que
 * marcar "só serviços" ainda pede o arquivo de atendimentos.
 */
export function arquivosNecessarios(e: EscopoDaImportacao): {
	atendimentos: boolean;
	vendas: boolean;
} {
	return {
		atendimentos: e.atendimentos || e.profissionais || e.servicos || e.clientes,
		vendas: e.vendas || e.clientes,
	};
}

// ── o que aconteceu ───────────────────────────────────────────────────

export interface ContagemDoObjeto {
	/** Não existia aqui. */
	criados: number;
	/** Já tinha vindo antes, e mudou ou foi confirmado. */
	atualizados: number;
	/** Linha sem identificador, ou apontando para alguém que não veio. */
	ignorados: number;
}

/**
 * Cliente conta duas coisas a mais, e só cliente.
 *
 * `adotados` e `cpfRepetido` dependem de haver um documento único por pessoa —
 * serviço, profissional, atendimento e venda não têm essa noção. Deixá-los no
 * tipo comum daria dois campos sempre zerados em quatro dos cinco objetos, duas
 * colunas mortas na tela, e nenhum lugar para pendurar a noção de conflito de
 * outro objeto no dia em que ela existir.
 */
export interface ContagemDeClientes extends ContagemDoObjeto {
	/**
	 * Já existia **sem origem** e passou a apontar para o sistema antigo.
	 *
	 * É o único número da importação que significa "encostei em algo que não fui
	 * eu que criei", e é onde um erro de casamento apareceria — a clínica
	 * precisa poder olhar para ele e achar grande demais.
	 */
	adotados: number;
	/**
	 * Entrou, mas sem o CPF: outra ficha já usa aquele CPF aqui.
	 *
	 * É cadastro repetido no sistema de origem — a mesma pessoa com dois códigos.
	 * As duas fichas entram, porque cada uma carrega uma parte do histórico e
	 * descartar uma perderia atendimento. Só uma fica com o documento, porque o
	 * documento é de uma pessoa só.
	 */
	cpfRepetido: number;
}

export const CONTAGEM_ZERO: ContagemDoObjeto = {
	criados: 0,
	atualizados: 0,
	ignorados: 0,
};

export type ResultadoDaSincronizacao = Record<ObjetoImportavel, ContagemDoObjeto> & {
	clientes: ContagemDeClientes;
};

export function resultadoZerado(): ResultadoDaSincronizacao {
	return {
		clientes: { ...CONTAGEM_ZERO, adotados: 0, cpfRepetido: 0 },
		profissionais: { ...CONTAGEM_ZERO },
		servicos: { ...CONTAGEM_ZERO },
		atendimentos: { ...CONTAGEM_ZERO },
		vendas: { ...CONTAGEM_ZERO },
	};
}

export function totalDe(c: ContagemDoObjeto): number {
	return c.criados + c.atualizados + adotadosDe(c);
}

/** Zero para quem não tem a noção. Evita um `in` espalhado por tela e resumo. */
export function adotadosDe(c: ContagemDoObjeto): number {
	return "adotados" in c ? (c as ContagemDeClientes).adotados : 0;
}

export function cpfRepetidoDe(c: ContagemDoObjeto): number {
	return "cpfRepetido" in c ? (c as ContagemDeClientes).cpfRepetido : 0;
}

/**
 * A chave de uma cliente no sistema de origem.
 *
 * O código do cadastro quando ele veio; o nome normalizado quando não veio. A
 * segunda forma é frágil de propósito e é assumida como tal — sem código, duas
 * clientes homônimas são uma só, e não existe informação na planilha que separe
 * as duas. O que **não** pode acontecer é a ausência de código virar uma
 * cliente nova a cada importação, que é o que aconteceria sem esta função.
 */
export function chaveExterna(codigo: string | null, chaveDoNome: string): string {
	return codigo !== null && codigo !== "" ? `c:${codigo}` : `n:${chaveDoNome}`;
}

/**
 * O código de cada pessoa, achado em qualquer um dos relatórios.
 *
 * Os dois trazem o código grudado no nome, mas nem sempre os dois trazem: um
 * relatório exportado de uma tela mais antiga vem só com o nome. Quando isso
 * acontece e cada linha vira sua própria chave, **a mesma pessoa entra duas
 * vezes** — uma pelo código, vinda das vendas, e outra pelo nome, vinda dos
 * atendimentos.
 *
 * O índice resolve emprestando o código de onde ele existe para onde não
 * existe. É a mesma ideia da chave por nome que junta as três planilhas, um
 * nível acima.
 */
export function indiceDeCodigos(
	linhas: ReadonlyArray<{ clienteCodigo: string | null; chave: string }>,
): Map<string, string> {
	const indice = new Map<string, string>();
	for (const l of linhas) {
		if (l.clienteCodigo === null || l.clienteCodigo === "") continue;
		/**
		 * O primeiro ganha. Duas linhas com o mesmo nome e códigos diferentes são
		 * duas pessoas homônimas de verdade — e nesse caso a que tem código
		 * próprio em cada linha resolve sozinha; só as sem código é que caem
		 * neste índice, e para elas qualquer escolha é um chute. Escolher o
		 * primeiro deixa o chute estável entre importações, que é o que importa.
		 */
		if (!indice.has(l.chave)) indice.set(l.chave, l.clienteCodigo);
	}
	return indice;
}

/** A chave de uma linha, já consultando o índice quando ela não trouxe código. */
export function chaveComIndice(
	linha: { clienteCodigo: string | null; chave: string },
	indice: ReadonlyMap<string, string>,
): string {
	return chaveExterna(linha.clienteCodigo ?? indice.get(linha.chave) ?? null, linha.chave);
}
