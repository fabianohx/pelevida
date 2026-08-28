"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	hrefDoAgente,
	type ItemDoTrilho,
	idNaRota,
	OFICINA,
	SECOES_DO_AGENTE,
	secaoDaOficina,
	secaoDoAgente,
} from "../../lib/trilho";

/**
 * O trilho da oficina, e a barra de topo.
 *
 * **O trilho inteiro é de cliente, e aqui isso é honesto.** Nos outros cascos só
 * o item aceso atravessa a fronteira, porque o resto é JSX puro que não depende
 * da rota. Aqui quase tudo depende: qual agente está aberto, quais seções
 * aparecem debaixo dele, e qual delas está acesa. Partir isso em três ilhas
 * daria três componentes de cliente lendo o mesmo `usePathname`.
 *
 * A frota vem pronta do servidor, com as contagens. Elas ficam **na seção**, e
 * não num rodapé de sinais: um "0" ao lado de Jeito de falar diz a mesma coisa
 * que "nenhum exemplo" e diz no lugar onde se clica para resolver.
 */

export interface AgenteNoTrilho {
	id: string;
	nome: string;
	/** Só quem atende ganha marca. Ligado ou não é assunto da tela do canal. */
	atendeCanal: boolean;
	exemplos: number;
	acervoProprio: number;
	regras: number;
}

/**
 * O selo diz o que a seção **lista**, não o que o agente lê.
 *
 * Conhecimento mostra só a camada dele — a da clínica tem tela própria —, então
 * o número ao lado tem que ser o dele. Com a contagem das duas camadas, o selo
 * dizia 4 e a tela abria vazia.
 */
const CONTAGEM: Record<
	string,
	keyof Pick<AgenteNoTrilho, "acervoProprio" | "exemplos" | "regras">
> = {
	"/agentes/[id]/conhecimento": "acervoProprio",
	"/agentes/[id]/jeito-de-falar": "exemplos",
	"/agentes/[id]/regras": "regras",
};

export function Trilho({
	frota,
	podem,
	conectado,
}: {
	frota: readonly AgenteNoTrilho[];
	/** As ações do papel de quem entrou. Seção sem permissão não aparece. */
	podem: readonly string[];
	conectado: boolean;
}) {
	const pathname = usePathname();
	const aberto = idNaRota(pathname);
	const secao = secaoDoAgente(pathname);
	const fora = secaoDaOficina(pathname);
	const pode = (i: ItemDoTrilho) => podem.includes(i.acao);

	return (
		<nav className="flex flex-col gap-xxs overflow-y-auto px-md">
			<span className="px-md pb-sm pt-sm text-tag font-bold uppercase tracking-[0.32px] text-muted-soft">
				Agentes
			</span>

			{frota.map((a) => (
				<div key={a.id} className="flex flex-col gap-xxs">
					<Item
						href={`/agentes/${a.id}`}
						aceso={a.id === aberto}
						rotulo={a.nome}
						cauda={
							a.atendeCanal ? (
								<span
									className="h-[8px] w-[8px] flex-none rounded-full bg-primary"
									title="atende no WhatsApp"
								/>
							) : null
						}
					/>

					{a.id === aberto &&
						SECOES_DO_AGENTE.filter(pode).map((s) => {
							const chave = CONTAGEM[s.href];
							return (
								<Item
									key={s.href}
									href={hrefDoAgente(a.id, s)}
									aceso={s.href === secao?.href}
									rotulo={s.rotulo}
									recuada
									cauda={
										chave ? <span className="text-caption-sm text-muted">{a[chave]}</span> : null
									}
								/>
							);
						})}
				</div>
			))}

			{frota.length === 0 && (
				<span className="px-md py-sm text-caption-sm text-muted">Nenhum ainda.</span>
			)}

			{/*
			  Nunca aceso. Ele é uma **ação**, não uma seção: pintado como a seção
			  aberta, ele competia com o agente selecionado e a lista parecia ter dois
			  itens abertos ao mesmo tempo.
			*/}
			<Item href="/agentes" aceso={false} rotulo="+ Criar agente" />

			{OFICINA.filter((i) => i.href !== "/agentes")
				.filter(pode)
				.map((i) => (
					<Item
						key={i.href}
						href={i.href}
						aceso={i.href === fora?.href}
						rotulo={i.rotulo}
						cauda={
							<span className="text-caption-sm text-muted">
								{conectado ? "conectado" : "sem canal"}
							</span>
						}
					/>
				))}
		</nav>
	);
}

/**
 * Um item do trilho.
 *
 * Só o aberto ganha fundo. O `hover` pintava com `surface-soft`, que ao lado de
 * `surface-strong` é a mesma coisa a um metro de distância — passar o mouse
 * fazia parecer que havia duas seções abertas. Aqui o hover muda só a cor da
 * letra.
 */
function Item({
	href,
	rotulo,
	aceso,
	recuada,
	cauda,
}: {
	href: string;
	rotulo: string;
	aceso: boolean;
	recuada?: boolean;
	cauda?: React.ReactNode;
}) {
	return (
		<Link
			href={href}
			aria-current={aceso ? "page" : undefined}
			className={`flex w-full items-center gap-sm rounded-sm p-md text-title leading-[1.25]
			            no-underline transition-colors ${recuada ? "ml-lg" : ""} ${
										aceso
											? "bg-surface-strong font-semibold text-ink"
											: "font-medium text-muted hover:text-ink"
									}`}
		>
			<span className="min-w-0 truncate">{rotulo}</span>
			{cauda ? <span className="ml-auto flex items-center">{cauda}</span> : null}
		</Link>
	);
}

/**
 * A seção aberta, na barra de topo.
 *
 * O nome do módulo já está no trilho; repeti-lo aqui gastaria a linha mais
 * visível da tela com o que a pessoa acabou de ler. O que muda a cada clique é
 * a seção, e é ela que fica — com o nome do agente por cima quando se está
 * dentro de um, porque "Regras" sozinho não diz de quem.
 *
 * A segunda linha vem do **catálogo**, não de um mapa por href aqui dentro.
 * Enquanto o mapa era paralelo, seção nova nascia com o subtítulo em branco e
 * nada acusava.
 */
export function Titulo({ frota }: { frota: readonly AgenteNoTrilho[] }) {
	const pathname = usePathname();
	const id = idNaRota(pathname);
	const agente = frota.find((a) => a.id === id);
	const secao = secaoDoAgente(pathname) ?? secaoDaOficina(pathname);

	return (
		<div className="min-w-0">
			{agente ? <span className="block text-caption-sm text-muted">{agente.nome}</span> : null}
			<b className="block text-display-sm font-semibold leading-[1.2] tracking-[-0.18px]">
				{secao?.rotulo ?? "Agentes"}
			</b>
			{!agente && secao?.descricao ? (
				<span className="text-body-sm text-muted">{secao.descricao}</span>
			) : null}
		</div>
	);
}
