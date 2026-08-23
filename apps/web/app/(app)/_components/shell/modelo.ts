import type { Action, ContadoresDaShell } from "@pelevia/core";

/**
 * O trilho, em dado.
 *
 * O catálogo é uma constante, não uma montagem espalhada pelo JSX: quem
 * adiciona uma tela precisa passar por aqui, e passar por aqui é lembrar de
 * três coisas que se esquece uma a uma — o grupo, a permissão e o que a barra
 * de topo escreve. Foi assim que Caixa, Estoque e Piloto ficaram construídos e
 * fora do menu.
 */

export interface ItemDoTrilho {
	href: string;
	rotulo: string;
	acao: Action;
	/**
	 * O que aparece no selo. `null` é o normal: um selo promete "tem coisa
	 * esperando por você", e um trilho onde tudo pisca é um trilho que ninguém
	 * lê. Só ganha selo o que decai quando alguém trabalha.
	 */
	contador?: keyof ContadoresDaShell;
}

export interface GrupoDoTrilho {
	titulo: string;
	itens: readonly ItemDoTrilho[];
}

export const TRILHO: readonly GrupoDoTrilho[] = [
	{
		titulo: "Hoje",
		itens: [
			{ href: "/radar", rotulo: "Radar", acao: "radar.read", contador: "radar" },
			{ href: "/agenda", rotulo: "Agenda", acao: "agenda.read", contador: "agenda" },
		],
	},
	{
		titulo: "Operação",
		itens: [
			{ href: "/clientes", rotulo: "Clientes", acao: "registry.read" },
			{ href: "/cadastros", rotulo: "Cadastros", acao: "registry.read" },
			{ href: "/base", rotulo: "Base de IA", acao: "corpus.read" },
		],
	},
	{
		titulo: "Financeiro",
		itens: [
			{ href: "/caixa", rotulo: "Caixa", acao: "pos.sell" },
			{ href: "/estoque", rotulo: "Estoque", acao: "finance.read", contador: "estoque" },
			{ href: "/relatorios", rotulo: "Relatórios", acao: "finance.read" },
		],
	},
	{
		titulo: "Sistema",
		itens: [
			{ href: "/piloto/agentes", rotulo: "Piloto automático", acao: "agents.read" },
			{ href: "/piloto/execucoes", rotulo: "Execuções", acao: "agents.read" },
			{ href: "/canais", rotulo: "Canais", acao: "clinic.settings" },
			{ href: "/inicio", rotulo: "Começar", acao: "clinic.settings" },
			{
				href: "/privacidade",
				rotulo: "Privacidade",
				acao: "lgpd.handleRequest",
				contador: "privacidade",
			},
		],
	},
];

/**
 * Mais específico primeiro. `/piloto/agentes` e `/piloto` não competem hoje,
 * mas uma rota-pai adicionada depois roubaria o filho em silêncio, e o sintoma
 * seria o título errado na barra — o tipo de coisa que ninguém liga a um
 * `startsWith`.
 *
 * Ordenado uma vez, no carregamento: `TRILHO` é constante, e `itemDaRota` roda
 * a cada navegação.
 */
const POR_ESPECIFICIDADE: readonly ItemDoTrilho[] = TRILHO.flatMap((g) => g.itens).sort(
	(a, b) => b.href.length - a.href.length,
);

/** O item que responde por esta rota, ou `null` fora do trilho. */
export function itemDaRota(pathname: string): ItemDoTrilho | null {
	return (
		POR_ESPECIFICIDADE.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)) ?? null
	);
}

/**
 * A segunda linha da barra de topo, uma frase por contador.
 *
 * `Record<keyof ContadoresDaShell, ...>` e não um mapa por rota: um selo novo
 * quebra o build aqui em vez de aparecer no menu com o topo mudo para sempre.
 * É a mesma receita do `PAPEL` no layout, e o motivo é o mesmo — o esquecimento
 * silencioso é o caro.
 *
 * `vazio` não é "nada por aqui". Dizer "estoque em ordem" é informação; deixar
 * a linha em branco faz a clínica achar que a tela não carregou.
 */
const FRASE: Record<keyof ContadoresDaShell, { vazio: string; um: string; varios: string }> = {
	radar: {
		vazio: "nada para decidir",
		um: "oportunidade para decidir",
		varios: "oportunidades para decidir",
	},
	agenda: {
		vazio: "nenhum atendimento hoje",
		um: "atendimento hoje",
		varios: "atendimentos hoje",
	},
	estoque: {
		vazio: "estoque em ordem",
		um: "lote pede atenção",
		varios: "lotes pedem atenção",
	},
	privacidade: {
		vazio: "nenhum pedido em aberto",
		um: "pedido em aberto",
		varios: "pedidos em aberto",
	},
};

/**
 * Diz o que a tela tem agora, e some quando não há o que dizer. Um subtítulo
 * fixo por rota seria decoração; este é o mesmo número do selo, escrito por
 * extenso — quem olha o topo não precisa procurar o trilho.
 */
export function subtitulo(item: ItemDoTrilho | null, c: ContadoresDaShell): string | null {
	if (!item?.contador) return null;

	const f = FRASE[item.contador];
	const n = c[item.contador];
	return n === 0 ? f.vazio : `${n} ${n === 1 ? f.um : f.varios}`;
}
