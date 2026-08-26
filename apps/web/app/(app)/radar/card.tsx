"use client";

import {
	AGUARDANDO_APROVACAO,
	emReais,
	nomeDeExibicao,
	ROTULO_DA_ESPECIE,
} from "@pelevia/core/browser";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { aprovar, desfazer, editarEAprovar, type Resposta, recusar } from "./actions";

/**
 * O card do Radar.
 *
 * Quatro elementos, sempre os quatro: **o valor**, **a evidência de por que
 * agora**, **a mensagem pronta** e **três botões**. Falta um e o card deixa de
 * ser decidível em dez segundos — que é o orçamento, medido com uma
 * recepcionista de verdade.
 *
 * Edição e recusa acontecem **em linha**. Um modal custa dois cliques e tira o
 * contexto da tela justamente quando a pessoa precisa dele para decidir.
 *
 * ## O que mudou no desenho
 *
 * A evidência era uma lista vertical — cinco linhas de `chave: valor`, uma
 * embaixo da outra, que faziam um card ter quarenta centímetros e a tela ter
 * dois metros. Agora é uma **tira horizontal** de pares: o rótulo em cima, o
 * número embaixo, lado a lado. Mesma informação, mesma regra do par, um quarto
 * da altura — e a comparação entre os campos passa a ser possível de um olhar.
 */

const VAZIO: Resposta = {};

export interface CardNaTela {
	id: string;
	cliente: string;
	especie: string;
	valorEsperadoCents: number;
	probabilidade: number;
	evidencia: Record<string, string>;
	corpo: string;
	motivoDaRota: string;
	/** Nulo em oportunidade da clínica — buraco na agenda não tem ficha. */
	clientId: string | null;
	/** Visitas por mês nos últimos doze. Vazio quando a oportunidade é da clínica. */
	historico: number[];
}

export function Card({ card, ordem = 0 }: { card: CardNaTela; ordem?: number }) {
	const [aprovado, aoAprovar, aprovando] = useActionState(aprovar, VAZIO);
	const [editado, aoEditar, editando] = useActionState(editarEAprovar, VAZIO);
	const [recusado, aoRecusar, recusando] = useActionState(recusar, VAZIO);
	const [desfeito, aoDesfazer, desfazendo] = useActionState(desfazer, VAZIO);

	const [modo, setModo] = useState<"lendo" | "editando" | "recusando">("lendo");
	const [corpo, setCorpo] = useState(card.corpo);

	const resposta = aprovado.feito
		? aprovado
		: editado.feito
			? editado
			: recusado.feito
				? recusado
				: { erro: aprovado.erro ?? editado.erro ?? recusado.erro ?? desfeito.erro };

	/**
	 * A entrada é escalonada: cada card entra um instante depois do anterior.
	 *
	 * Não é enfeite — é o que faz a lista ser lida de cima para baixo em vez de
	 * aparecer inteira como um bloco. Sessenta milissegundos de diferença bastam,
	 * e `prefers-reduced-motion` desliga tudo em `globals.css`.
	 */
	const entrada = { animationDelay: `${Math.min(ordem, 8) * 60}ms` };

	/**
	 * Depois de decidir, o card vira uma linha — com o desfazer enquanto ele
	 * existir. É a única tela do produto onde uma ação irreversível fica
	 * visível depois de acontecer, e é de propósito: some do jeito certo, mas
	 * não some antes de a pessoa poder mudar de ideia.
	 */
	if (resposta.feito && !desfeito.feito) {
		return (
			<li className="rounded-md border border-hairline bg-surface-card px-lg py-md">
				<div className="flex flex-wrap items-center justify-between gap-sm">
					<p className="m-0 text-body-sm text-muted">
						{nomeDeExibicao(card.cliente)} · {resposta.feito}
					</p>
					{resposta.desfazerAte ? (
						<form action={aoDesfazer}>
							<input type="hidden" name="opportunityId" value={card.id} />
							<Desfazer ate={resposta.desfazerAte} rodando={desfazendo} />
						</form>
					) : null}
				</div>
				{desfeito.erro ? (
					<p role="alert" className="m-0 mt-xs text-caption-sm text-error">
						{desfeito.erro}
					</p>
				) : null}
			</li>
		);
	}

	return (
		<li
			style={entrada}
			className="entra rounded-lg border border-hairline bg-surface-card transition-shadow
			           hover:border-border-strong hover:shadow-card"
		>
			{/* 1. Quem, e quanto. */}
			<div className="flex flex-wrap items-start justify-between gap-md px-lg pt-lg">
				<div className="min-w-0">
					{/*
					  A espécie vira etiqueta. "esfriando" e "aniversário" pedem
					  conversas diferentes, e ler o parágrafo inteiro para descobrir
					  qual é custa os dez segundos que o card tem.
					*/}
					<span className="block text-badge font-semibold uppercase tracking-[0.6px] text-muted">
						{ROTULO_DA_ESPECIE[card.especie as keyof typeof ROTULO_DA_ESPECIE] ?? card.especie}
					</span>
					{/*
					  O nome abre a ficha.

					  Antes de mandar mensagem para quem sumiu há 146 dias, a recepção
					  quer ver o histórico — e a alternativa era decorar o nome e
					  procurar em Clientes, o que ninguém faz: manda assim mesmo.
					*/}
					{/*
					  O nome sai da caixa alta da importação.

					  O Belle exporta `ELIENE DE FÁTIMA RODRIGUES DE MESQUITA`, e cinco
					  nomes gritando em sequência fazem o Radar parecer planilha. É
					  correção de **exibição**: `clients.name` continua como a clínica o
					  gravou, e nome com minúscula em algum lugar passa intacto.
					*/}
					<h3 className="m-0 mt-xxs text-title font-medium text-ink">
						{card.clientId === null ? (
							nomeDeExibicao(card.cliente)
						) : (
							<Link href={`/clientes/${card.clientId}`} className="hover:underline">
								{nomeDeExibicao(card.cliente)}
							</Link>
						)}
					</h3>
				</div>

				<div className="text-right">
					<span className="block text-display-sm font-semibold tabular-nums leading-none text-ink">
						{emReais(card.valorEsperadoCents)}
					</span>
					{/*
					  A barra existe para **comparar**, não para precisar: 12% e 62% se
					  distinguem antes de a pessoa ler o número. O número fica do lado
					  porque a régua do produto é que todo número mostra a conta — e
					  porque estimativa é rotulada como estimativa, sempre.
					*/}
					<span className="mt-sm flex items-center justify-end gap-sm">
						<span
							className="h-[4px] w-[64px] shrink-0 overflow-hidden rounded-full bg-hairline-soft"
							aria-hidden="true"
						>
							<span
								className="block h-full rounded-full bg-primary"
								style={{ width: `${Math.max(2, Math.round(card.probabilidade * 100))}%` }}
							/>
						</span>
						<span className="text-micro tabular-nums text-muted">
							{Math.round(card.probabilidade * 100)}% de chance
						</span>
					</span>
				</div>
			</div>

			{/*
			  2. Por que agora.

			  O par continua par: "última visita" em cima, "há 45 dias" embaixo. É o
			  par que deixa a dona conferir a conta em vez de confiar nela — uma
			  frase corrida só pode ser acreditada.
			*/}
			<div className="mt-lg flex flex-wrap items-end gap-x-xl gap-y-md border-t border-hairline-soft px-lg py-md">
				{Object.entries(card.evidencia).map(([chave, valor]) => (
					<div key={chave}>
						<span className="block text-micro text-muted">{chave}</span>
						<span className="block text-body-sm font-medium tabular-nums text-ink">
							{comoData(valor)}
						</span>
					</div>
				))}
				{card.historico.length > 0 ? <Historico meses={card.historico} /> : null}
			</div>

			<div className="px-lg pb-lg">
				{/*
				  3. Por que este não saiu sozinho.

				  A tarja é o que separa um motor de uma caixa-preta: a clínica vê a
				  regra que segurou a mensagem, e é olhando essa frase que ela decide
				  se confia em soltar o piloto automático mais um passo.

				  Só quando o motivo diz alguma coisa: "Aguardando aprovação" aparecia
				  em todos os cards, sempre igual, e linha que nunca varia não é
				  transparência, é ruído.
				*/}
				{card.motivoDaRota !== AGUARDANDO_APROVACAO ? (
					<p className="m-0 mb-md rounded-sm bg-surface-soft px-base py-sm text-caption-sm leading-[1.45] text-ink-body">
						<b className="font-semibold text-ink">Ficou no Radar:</b> {card.motivoDaRota}
					</p>
				) : null}

				{/*
				  4. A mensagem pronta.

				  O filete em Rausch à esquerda é o que diz "isto é o que vai sair" —
				  antes era um parágrafo em caixa cinza, do mesmo peso da tarja acima,
				  e os dois se confundiam.
				*/}
				{modo === "editando" ? (
					<textarea
						value={corpo}
						onChange={(e) => setCorpo(e.target.value)}
						rows={4}
						aria-label="Mensagem"
						className="mb-md w-full rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm text-ink"
					/>
				) : (
					<p className="m-0 mb-lg border-l-2 border-primary pl-base text-body-sm leading-[1.5] text-ink">
						{card.corpo}
					</p>
				)}

				{/* 5. Três botões. */}
				{modo === "lendo" && (
					<div className="flex flex-wrap items-center gap-sm">
						<form action={aoAprovar}>
							<input type="hidden" name="opportunityId" value={card.id} />
							<button type="submit" disabled={aprovando} className={PRIMARIO}>
								{aprovando ? "Enviando…" : "Enviar"}
							</button>
						</form>
						<button type="button" onClick={() => setModo("editando")} className={SECUNDARIO}>
							Editar
						</button>
						<button type="button" onClick={() => setModo("recusando")} className={TERCIARIO}>
							Agora não
						</button>
						{resposta.erro && (
							<span role="alert" className="text-caption-sm text-error">
								{resposta.erro}
							</span>
						)}
					</div>
				)}

				{modo === "editando" && (
					<form action={aoEditar} className="flex flex-wrap items-center gap-sm">
						<input type="hidden" name="opportunityId" value={card.id} />
						<input type="hidden" name="corpo" value={corpo} />
						<button type="submit" disabled={editando} className={PRIMARIO}>
							{editando ? "Enviando…" : "Enviar assim"}
						</button>
						<button
							type="button"
							onClick={() => {
								setCorpo(card.corpo);
								setModo("lendo");
							}}
							className={TERCIARIO}
						>
							Cancelar
						</button>
						{resposta.erro && (
							<span role="alert" className="text-caption-sm text-error">
								{resposta.erro}
							</span>
						)}
					</form>
				)}

				{modo === "recusando" && (
					<form action={aoRecusar} className="flex flex-wrap items-center gap-sm">
						<input type="hidden" name="opportunityId" value={card.id} />
						{/*
						 * O motivo é obrigatório: recusa sem motivo é um número, com motivo
						 * é uma correção. É o único jeito de o motor parar de sugerir o
						 * mesmo erro.
						 */}
						<input
							name="motivo"
							aria-label="Por que não"
							placeholder="Por quê?"
							className="min-w-[220px] flex-1 rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm"
						/>
						<button type="submit" disabled={recusando} className={SECUNDARIO}>
							Confirmar
						</button>
						<button type="button" onClick={() => setModo("lendo")} className={TERCIARIO}>
							Voltar
						</button>
						{resposta.erro && (
							<span role="alert" className="text-caption-sm text-error">
								{resposta.erro}
							</span>
						)}
					</form>
				)}
			</div>
		</li>
	);
}

/**
 * Data ISO vira data de gente.
 *
 * A evidência é um mapa de texto para texto: o motor escreve o que sabe, e
 * algumas espécies escrevem `2026-08-23`. Na tela isso é uma data de banco de
 * dados — ninguém lê "vinte e seis, zero oito" e pensa em ontem. A conversão é
 * de exibição e fica aqui, no único lugar que desenha o par.
 *
 * Só toca no que é inequivocamente uma data. Qualquer outro texto passa
 * intacto, inclusive os que têm números dentro.
 */
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function comoData(valor: string): string {
	const m = ISO.exec(valor);
	return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

/**
 * O botão de desfazer, com o tempo que sobra.
 *
 * A contagem é **do relógio de quem olha**, e não de um número que o servidor
 * mandou uma vez: a pessoa pode ter saído da aba e voltado, e um "29s" parado
 * na tela é pior que nenhum — ele promete um tempo que já acabou.
 *
 * Some sozinho quando acaba. Botão que continua ali depois da hora convida o
 * clique que vai falhar.
 */
function Desfazer({ ate, rodando }: { ate: number; rodando: boolean }) {
	const [restam, setRestam] = useState(() => Math.max(0, Math.ceil((ate - Date.now()) / 1000)));

	useEffect(() => {
		if (restam <= 0) return;
		const t = setTimeout(() => setRestam(Math.max(0, Math.ceil((ate - Date.now()) / 1000))), 1000);
		return () => clearTimeout(t);
	}, [ate, restam]);

	if (restam <= 0) return null;

	/**
	 * O relógio só aparece quando ele significa pressa.
	 *
	 * A janela é de trinta segundos no caso normal — e de horas quando a
	 * mensagem foi adiada para o dia seguinte, porque até lá dá para cancelar.
	 * `Desfazer (28448s)` foi o que a tela mostrou na primeira vez: um número
	 * exato e inútil, que faz a pessoa calcular em vez de decidir.
	 */
	const rotulo = restam > 90 ? "Desfazer" : `Desfazer (${restam}s)`;

	return (
		<button type="submit" disabled={rodando} className={TERCIARIO}>
			{rodando ? "Cancelando…" : rotulo}
		</button>
	);
}

/**
 * Doze meses de visitas, uma barra por mês.
 *
 * O que ela responde é a pergunta que "há 146 dias" faz a pessoa calcular:
 * *ela vinha sempre?* Uma cliente que vinha todo mês e parou e outra que aparece
 * de vez em quando têm o mesmo "146 dias" e não têm a mesma conversa.
 *
 * A escala é a **própria cliente** — a barra cheia é o mês em que ela mais veio.
 * Uma escala comum a todas faria a cliente de uma visita por mês virar um traço
 * plano ao lado da de pacote intensivo, que é justamente onde o sinal está.
 *
 * Ela entra na tira de evidência como mais um par, e não numa faixa própria: é
 * evidência como as outras, e uma faixa só para ela empurrava tudo para baixo.
 */
function Historico({ meses }: { meses: number[] }) {
	const teto = Math.max(...meses, 1);
	const total = meses.reduce((a, b) => a + b, 0);
	if (total === 0) return null;

	return (
		<div className="min-w-[180px] flex-1">
			<span className="block text-micro text-muted">visitas por mês · 12 meses</span>
			{/*
			 * Os meses embaixo não são enfeite: sem eles, doze barras finas com
			 * cinco vazias no fim são um borrão. É o rótulo que transforma "parou"
			 * em "parou em março".
			 */}
			<div
				className="mt-xs flex h-[26px] items-end gap-[3px]"
				role="img"
				aria-label={`Visitas por mês nos últimos doze meses: ${meses.join(", ")}.`}
			>
				{meses.map((n, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: a posição é o mês; é a identidade
						key={i}
						/*
						 * Sem raio: `--r-xs` é 4px e a barra tem ~5px de largura — um
						 * canto arredondado aí vira uma cúpula. Reto é `--r-none`, que
						 * está na grade; `1px` não está, e classe fora do vocabulário
						 * não falha, só não pinta.
						 */
						className={n === 0 ? "h-[2px] flex-1 bg-hairline-soft" : "flex-1 bg-primary"}
						style={n === 0 ? undefined : { height: `${Math.max(12, (n / teto) * 100)}%` }}
					/>
				))}
			</div>
			<div className="mt-xxs flex gap-[3px]" aria-hidden="true">
				{meses.map((_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a posição é o mês; é a identidade
					<span key={i} className="flex-1 text-center text-[9px] leading-none text-muted-soft">
						{rotuloDoMes(i, meses.length)}
					</span>
				))}
			</div>
		</div>
	);
}

/**
 * O nome do mês daquela barra.
 *
 * A última posição é o mês corrente, então a contagem anda para trás a partir
 * de hoje. Fica no cliente de propósito: o rótulo é do relógio de quem olha, e
 * uma clínica que abre a tela às 23h59 do dia 31 não deve ver o mês de ontem.
 */
function rotuloDoMes(posicao: number, total: number): string {
	const d = new Date();
	d.setDate(1);
	d.setMonth(d.getMonth() - (total - 1 - posicao));
	return d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
}

const PRIMARIO =
	"rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary transition-colors hover:bg-primary-active disabled:opacity-60";
const SECUNDARIO =
	"rounded-md border border-hairline bg-surface-card px-lg py-md text-body-sm text-ink transition-colors hover:border-border-strong disabled:opacity-60";
const TERCIARIO = "px-md py-md text-caption-sm text-muted underline hover:text-ink";
