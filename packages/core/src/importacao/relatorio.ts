import {
	type AtendimentoImportado,
	chaveDoNome,
	classificarServicos,
	type ServicoClassificado,
	type VendaImportada,
} from "./belle";

/**
 * O relatório de conferência.
 *
 * A importação **não** é o fim do onboarding: é o começo de uma conferência. A
 * clínica precisa ver, antes de confiar, duas listas que o sistema montou
 * sozinho — os serviços que ele marcou como sensíveis, e as pessoas que ele não
 * conseguiu casar entre as planilhas.
 *
 * Sem essas duas listas a importação parece perfeita, e o erro aparece meses
 * depois: um serviço íntimo citado numa mensagem, ou uma cliente com metade do
 * histórico.
 */

export interface RelatorioDeConferencia {
	clientes: number;
	servicos: number;
	profissionais: number;
	atendimentos: number;
	vendas: number;
	vendasForaDaReceita: number;
	linhasIgnoradas: number;
	receitaCents: number;

	/** **Toda** classificação automática, sensível ou não. */
	classificacoes: ServicoClassificado[];
	/** Quem apareceu numa planilha e não na outra. */
	naoCasados: NaoCasado[];
}

export interface NaoCasado {
	nome: string;
	chave: string;
	ondeApareceu: "só nos atendimentos" | "só nas vendas";
	linhas: number;
}

/**
 * Quem aparece de um lado e não do outro.
 *
 * Não é erro: cliente que só comprou produto não tem atendimento, e cliente de
 * pacote antigo tem atendimento sem venda no período exportado. É informação —
 * e é a lista que responde "cadê o histórico da fulana" antes de alguém
 * perguntar.
 */
export function acharNaoCasados(
	atendimentos: readonly AtendimentoImportado[],
	vendas: readonly VendaImportada[],
): NaoCasado[] {
	const porAtendimento = new Map<string, { nome: string; n: number }>();
	for (const a of atendimentos) {
		const atual = porAtendimento.get(a.chave);
		porAtendimento.set(a.chave, { nome: a.cliente, n: (atual?.n ?? 0) + 1 });
	}

	const porVenda = new Map<string, { nome: string; n: number }>();
	for (const v of vendas) {
		const atual = porVenda.get(v.chave);
		porVenda.set(v.chave, { nome: v.cliente, n: (atual?.n ?? 0) + 1 });
	}

	const fora: NaoCasado[] = [];
	for (const [chave, d] of porAtendimento) {
		if (!porVenda.has(chave)) {
			fora.push({ nome: d.nome, chave, ondeApareceu: "só nos atendimentos", linhas: d.n });
		}
	}
	for (const [chave, d] of porVenda) {
		if (!porAtendimento.has(chave)) {
			fora.push({ nome: d.nome, chave, ondeApareceu: "só nas vendas", linhas: d.n });
		}
	}

	return fora.sort((a, b) => b.linhas - a.linhas);
}

export function montarRelatorio(
	atendimentos: readonly AtendimentoImportado[],
	vendas: readonly VendaImportada[],
	ignoradas: number,
	ehSensivel: (texto: string) => boolean,
): RelatorioDeConferencia {
	const nomesDeServico = [
		...atendimentos.map((a) => a.servico),
		...vendas.flatMap((v) => v.servicos),
	].filter((s) => s !== "");

	const receita = vendas.filter((v) => v.contaComoReceita).reduce((a, v) => a + v.liquidoCents, 0);

	return {
		clientes: new Set([...atendimentos.map((a) => a.chave), ...vendas.map((v) => v.chave)]).size,
		servicos: new Set(nomesDeServico).size,
		profissionais: new Set(
			atendimentos.map((a) => chaveDoNome(a.profissional)).filter((p) => p !== ""),
		).size,
		atendimentos: atendimentos.length,
		vendas: vendas.length,
		vendasForaDaReceita: vendas.filter((v) => !v.contaComoReceita).length,
		linhasIgnoradas: ignoradas,
		receitaCents: receita,
		classificacoes: classificarServicos(nomesDeServico, ehSensivel),
		naoCasados: acharNaoCasados(atendimentos, vendas),
	};
}

function reais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** O relatório em texto, para quem roda a importação ler antes de liberar. */
export function relatorioEmTexto(r: RelatorioDeConferencia): string {
	const sensiveis = r.classificacoes.filter((c) => c.privacidade === "sensitive");

	const linhas = [
		"CONFERÊNCIA DA IMPORTAÇÃO",
		"",
		`${r.clientes} clientes · ${r.servicos} serviços · ${r.profissionais} profissionais`,
		`${r.atendimentos} atendimentos · ${r.vendas} vendas`,
		`${reais(r.receitaCents)} de receita (${r.vendasForaDaReceita} vendas fora: canceladas, ` +
			"suspensas, desmarcadas)",
		`${r.linhasIgnoradas} linhas da planilha ignoradas (totais, cabeçalhos, forma de pagamento)`,
		"",
		`PRIVACIDADE — ${sensiveis.length} de ${r.classificacoes.length} serviços marcados como`,
		"sensíveis pelo sistema. Confira: serviço sensível não aparece na tela de bloqueio nem",
		"em mensagem automática. O que ficou de fora e deveria estar dentro é o erro caro.",
		"",
		...sensiveis.map((c) => `  [sensível] ${c.nome}`),
		"",
		...r.classificacoes
			.filter((c) => c.privacidade === "public")
			.map((c) => `  [público]  ${c.nome}`),
		"",
		`NÃO CASADOS — ${r.naoCasados.length} pessoas aparecem numa planilha e não na outra.`,
		"Não é erro: quem só comprou produto não tem atendimento, e quem está queimando pacote",
		'antigo não tem venda no período. É a lista que responde "cadê o histórico da fulana".',
		"",
		...r.naoCasados.slice(0, 50).map((n) => `  ${n.nome} — ${n.ondeApareceu} (${n.linhas} linhas)`),
	];

	if (r.naoCasados.length > 50) {
		linhas.push(`  … e mais ${r.naoCasados.length - 50}.`);
	}

	return linhas.join("\n");
}
