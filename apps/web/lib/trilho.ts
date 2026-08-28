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
	 * O que esta tela faz, em uma linha, para a barra de topo. Só o trilho de
	 * dentro de um módulo usa: no da clínica, quem escreve a segunda linha é o
	 * contador. Ficava num `Record` por href dentro do casco, e nada obrigava os
	 * dois a andarem juntos — seção nova aparecia com o subtítulo em branco, sem
	 * o TypeScript acusar, porque indexar por string solta sempre compila.
	 */
	descricao?: string;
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
			{ href: "/agentes", rotulo: "Agentes", acao: "agents.read" },
			{ href: "/piloto/agentes", rotulo: "Piloto automático", acao: "agents.read" },
			{ href: "/piloto/execucoes", rotulo: "Execuções", acao: "agents.read" },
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
 * O trilho de dentro da oficina de agentes.
 *
 * O módulo tem casco próprio: em `/agentes` o trilho da clínica sai de cena e a
 * frota fica no lugar dele — quem está montando um agente não vai ao Caixa no
 * clique seguinte.
 *
 * São **dois** níveis. Este é o de fora: a lista de agentes (que é dado, e por
 * isso não está aqui) e o canal, que é da clínica inteira e não de um agente.
 */
export const OFICINA: readonly ItemDoTrilho[] = [
	{
		href: "/agentes",
		rotulo: "Agentes",
		acao: "agents.read",
		descricao: "quem a clínica montou, e o que cada um sabe",
	},
	{
		href: "/whatsapp",
		rotulo: "WhatsApp",
		acao: "clinic.settings",
		descricao: "o número da clínica, e quem responde por ele",
	},
];

/**
 * As seções de dentro de um agente.
 *
 * O href é o **template da rota**, com `[id]` literal, e não um caminho pronto.
 * Não é economia: é o que deixa `check-trilho.py` comparar catálogo com
 * diretório sem exceção nenhuma — o template *é* o nome da pasta. Um catálogo
 * com href montado em tempo de execução obrigaria o script a adivinhar, e
 * adivinhar é como Caixa, Estoque e Piloto ficaram fora do menu.
 *
 * `hrefDoAgente` é quem monta o link de verdade.
 */
export const SECOES_DO_AGENTE: readonly ItemDoTrilho[] = [
	{
		href: "/agentes/[id]",
		rotulo: "Configuração",
		acao: "agents.read",
		descricao: "o que ele faz, e a prova antes de salvar",
	},
	{
		href: "/agentes/[id]/conhecimento",
		rotulo: "Conhecimento",
		acao: "corpus.read",
		descricao: "o material que só este agente lê",
	},
	{
		href: "/agentes/[id]/jeito-de-falar",
		rotulo: "Jeito de falar",
		acao: "corpus.read",
		descricao: "as conversas de verdade que ensinam o tom",
	},
	{
		href: "/agentes/[id]/regras",
		rotulo: "Regras",
		acao: "agents.write",
		descricao: "o que fazer e o que não fazer, linha a linha",
	},
	{
		href: "/agentes/[id]/ensaio",
		rotulo: "Ensaio",
		acao: "agents.read",
		descricao: "converse com ele fingindo ser a cliente",
	},
];

/** O link de verdade para uma seção deste agente. */
export function hrefDoAgente(id: string, secao: ItemDoTrilho): string {
	return secao.href.replace("[id]", id);
}

/**
 * Quem responde por esta rota, do mais específico para o menos.
 *
 * `/piloto/agentes` e `/piloto` não competem hoje, mas uma rota-pai adicionada
 * depois roubaria o filho em silêncio, e o sintoma seria o título errado na
 * barra — o tipo de coisa que ninguém liga a um `startsWith`.
 *
 * A ordenação acontece **uma vez**, no carregamento, e a busca a cada
 * navegação. Existe uma função só porque há dois catálogos: enquanto eram duas
 * cópias lado a lado, a regra de empate estava escrita duas vezes e um ajuste
 * numa delas não chegava à outra.
 */
function porRota(itens: readonly ItemDoTrilho[]): (pathname: string) => ItemDoTrilho | null {
	const ordenados = [...itens].sort((a, b) => b.href.length - a.href.length);
	return (pathname) =>
		ordenados.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)) ?? null;
}

/** O item do trilho da clínica que responde por esta rota, ou `null` fora dele. */
export const itemDaRota = porRota(TRILHO.flatMap((g) => g.itens));

/** A seção de fora da oficina — a frota ou o canal —, ou `null` fora do módulo. */
export const secaoDaOficina = porRota(OFICINA);

/**
 * A seção de dentro de um agente, aberta agora.
 *
 * O `[id]` da rota real é trocado pelo do template antes da comparação: sem
 * isso, `/agentes/9f21/regras` não casaria com `/agentes/[id]/regras` e o
 * trilho abriria sem nada aceso.
 */
export function secaoDoAgente(pathname: string): ItemDoTrilho | null {
	const partes = pathname.split("/");
	if (partes[1] !== "agentes" || !partes[2]) return null;
	return dentroDoAgente(
		`/agentes/[id]${partes.slice(3).length ? `/${partes.slice(3).join("/")}` : ""}`,
	);
}

const dentroDoAgente = porRota(SECOES_DO_AGENTE);

/** O id do agente na rota, ou `null` quando não se está dentro de um. */
export function idNaRota(pathname: string): string | null {
	const partes = pathname.split("/");
	return partes[1] === "agentes" && partes[2] ? partes[2] : null;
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
