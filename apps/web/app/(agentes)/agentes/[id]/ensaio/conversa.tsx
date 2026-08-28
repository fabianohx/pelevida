"use client";

import { useId, useState, useTransition } from "react";
import {
	encerrar,
	escolherCliente,
	novaConversa,
	type Replay,
	type RespostaDoEnsaio,
	reexecutar,
	responder,
} from "../actions";
import { Formatado } from "../bolha";
import { centavos, ENTRADA } from "../estilo";

/**
 * O ensaio.
 *
 * A tela existe para responder uma pergunta que nenhuma suíte de testes
 * responde: **este agente atende bem?** Por isso ela não mostra só a resposta.
 * Debaixo de cada uma fica o que ele leu do acervo, o que o guarda-corpo achou
 * do que ele escreveu, quanto da conversa ele ainda tem na cabeça e o que
 * aconteceria com aquela mensagem num WhatsApp de verdade.
 *
 * A conversa é gravada. Recarregar não perde nada — que é o ponto de ter
 * memória, e é o que se está ensaiando aqui tanto quanto o tom.
 *
 * **As regras ficam ao lado, e mexer nelas vale na mensagem seguinte.** É o
 * ciclo inteiro desta tela: escreve, lê, desliga um "nunca", escreve de novo. O
 * botão de refazer fecha o ciclo — as mesmas perguntas, a configuração de
 * agora, lado a lado com o que veio antes.
 */

export interface BolhaInicial {
	quem: "cliente" | "agente" | "humano";
	texto: string;
}

interface Bolha {
	quem: "cliente" | "agente" | "humano";
	texto: string;
	resposta?: RespostaDoEnsaio;
}

export interface ClienteNaTela {
	id: string;
	nome: string;
}

export function Conversa({
	agentId,
	conversaId,
	inicial,
	clientes,
	clienteAtual,
	encerrada,
	painel,
}: {
	agentId: string;
	conversaId: string | null;
	inicial: readonly BolhaInicial[];
	clientes: readonly ClienteNaTela[];
	clienteAtual: string | null;
	encerrada: boolean;
	/** O painel de regras, montado no servidor e encaixado à direita. */
	painel: React.ReactNode;
}) {
	const [bolhas, setBolhas] = useState<Bolha[]>(() => inicial.map((b) => ({ ...b })));
	const [conversa, setConversa] = useState<string | null>(conversaId);
	const [cliente, setCliente] = useState<string | null>(clienteAtual);
	const [fechada, setFechada] = useState(encerrada);
	const [aviso, setAviso] = useState("");
	const [texto, setTexto] = useState("");
	const [pensando, comecar] = useTransition();
	const [replay, setReplay] = useState<Replay | null>(null);
	const [refazendo, comecarReplay] = useTransition();
	const id = useId();

	function enviar() {
		const mensagem = texto.trim();
		if (mensagem === "" || pensando || fechada) return;

		setBolhas((b) => [...b, { quem: "cliente", texto: mensagem }]);
		setTexto("");
		setAviso("");

		comecar(async () => {
			const r = await responder({ agentId, conversaId: conversa, mensagem, clientId: cliente });
			setConversa(r.conversaId);
			setBolhas((b) => [...b, { quem: "agente", texto: r.texto, resposta: r }]);
		});
	}

	function recomecar() {
		comecar(async () => {
			setConversa(await novaConversa(agentId, cliente));
			setBolhas([]);
			setFechada(false);
			setAviso("");
			setReplay(null);
		});
	}

	/**
	 * Encerrar é o que autoriza a memória: só conversa encerrada é recuperada
	 * numa conversa futura daquela cliente. Por isso o botão diz o que faz.
	 */
	function guardar() {
		if (!conversa) return;
		comecar(async () => {
			const r = await encerrar(agentId, conversa);
			setFechada(true);
			setAviso(
				r.resumo ? `Guardado na memória: “${r.resumo.slice(0, 160)}”` : "Conversa encerrada.",
			);
		});
	}

	function trocarCliente(valor: string) {
		const escolhido = valor === "" ? null : valor;
		setCliente(escolhido);
		if (conversa) comecar(async () => void (await escolherCliente(conversa, escolhido)));
	}

	/**
	 * Refaz o roteiro com a configuração de agora.
	 *
	 * Cada pergunta roda contra o histórico **original**, e não numa conversa
	 * nova: se as respostas novas alimentassem a janela, os dois lados
	 * divergiriam no segundo turno e uma diferença no oitavo seria
	 * indistinguível de uma consequência do segundo.
	 */
	function refazer() {
		if (!conversa) return;
		comecarReplay(async () => {
			setReplay(null);
			setReplay(await reexecutar(agentId, conversa));
		});
	}

	return (
		<div className="grid gap-lg lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
			<section className="flex min-h-[560px] flex-col rounded-md border border-hairline bg-surface-card p-lg">
				<div className="flex flex-wrap items-baseline justify-between gap-md">
					<div className="flex items-center gap-sm">
						<label htmlFor={`${id}-c`} className="text-caption-sm text-muted">
							Falando como
						</label>
						{/*
						 * Escolher a cliente é o que permite ensaiar a memória longa: sem
						 * ela, não há de quem lembrar. Trocar no meio é permitido — o
						 * ensaio é para experimentar.
						 */}
						<select
							id={`${id}-c`}
							value={cliente ?? ""}
							onChange={(e) => trocarCliente(e.target.value)}
							disabled={fechada}
							className="rounded-sm border border-hairline bg-canvas px-sm py-xs text-caption-sm text-ink"
						>
							<option value="">alguém que não está no cadastro</option>
							{clientes.map((c) => (
								<option key={c.id} value={c.id}>
									{c.nome}
								</option>
							))}
						</select>
					</div>
					<div className="flex items-center gap-sm">
						<button
							type="button"
							onClick={refazer}
							disabled={refazendo || pensando || !conversa || bolhas.length === 0}
							className="rounded-sm border border-hairline px-md py-xs text-caption-sm text-muted
						           transition-colors hover:border-border-strong hover:text-ink disabled:opacity-60"
						>
							{refazendo ? "Refazendo…" : "Refazer com a configuração de agora"}
						</button>
						<button
							type="button"
							onClick={guardar}
							disabled={pensando || fechada || bolhas.length === 0}
							className="rounded-sm border border-hairline px-md py-xs text-caption-sm text-muted
						           transition-colors hover:border-border-strong hover:text-ink disabled:opacity-60"
						>
							Encerrar e guardar
						</button>
						<button
							type="button"
							onClick={recomecar}
							disabled={pensando || bolhas.length === 0}
							className="rounded-sm border border-hairline px-md py-xs text-caption-sm text-muted
						           transition-colors hover:border-border-strong hover:text-ink disabled:opacity-60"
						>
							Nova conversa
						</button>
					</div>
				</div>
				<p className="mt-xs mb-md text-caption-sm text-muted">
					Escreva como se você fosse a cliente. Nada daqui é enviado a ninguém — mas fica gravado.
					{cliente
						? " Ao encerrar, o resumo entra na memória desta cliente e volta nas próximas conversas dela."
						: " Sem cliente escolhida, nada disso vira memória de ninguém."}
				</p>

				{aviso && (
					<p role="status" className="m-0 mb-md text-caption-sm text-muted">
						{aviso}
					</p>
				)}

				<ol className="m-0 flex flex-1 list-none flex-col gap-sm rounded-md bg-surface-soft p-md">
					{bolhas.length === 0 && (
						<li className="text-body-sm text-muted">
							Comece por onde uma cliente começa: “oi, vocês abrem sábado?”
						</li>
					)}
					{bolhas.map((b, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a conversa só cresce no fim
						<li key={i} className={b.quem === "cliente" ? "self-end" : "self-start"}>
							{b.quem === "cliente" ? (
								<p className={`${BOLHA} rounded-br-xs bg-surface-strong text-ink`}>
									<Formatado texto={b.texto} />
								</p>
							) : b.resposta ? (
								<DoAgente resposta={b.resposta} />
							) : (
								/* Veio do banco: o raio-x daquele turno não foi guardado. */
								<p className={`${BOLHA} rounded-bl-xs border border-hairline bg-surface-card`}>
									<Formatado texto={b.texto} />
								</p>
							)}
						</li>
					))}
					{pensando && <li className="self-start text-caption-sm text-muted">escrevendo…</li>}
				</ol>

				<div className="mt-md flex items-end gap-sm">
					<label htmlFor={id} className="sr-only">
						Mensagem da cliente
					</label>
					<textarea
						id={id}
						rows={2}
						value={texto}
						onChange={(e) => setTexto(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								enviar();
							}
						}}
						className={ENTRADA}
						placeholder="oi, vocês abrem sábado?"
					/>
					<button
						type="button"
						onClick={enviar}
						disabled={pensando || fechada}
						className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary
					           transition-colors hover:bg-primary-active disabled:opacity-60"
					>
						Enviar
					</button>
				</div>

				{(replay || refazendo) && <Comparado replay={replay} rodando={refazendo} />}
			</section>

			{/*
			  O painel fica **ao lado**, e não numa aba: mexer numa regra e mandar a
			  mesma pergunta é o ciclo inteiro desta tela, e uma aba transforma esse
			  ciclo em dois cliques e uma perda de contexto.
			*/}
			<aside
				className="flex h-fit flex-col rounded-md border border-hairline bg-surface-card p-lg
			                  lg:sticky lg:top-[96px]"
			>
				{painel}
			</aside>
		</div>
	);
}

/**
 * Antes e depois, pergunta a pergunta.
 *
 * O que muda ganha tinta; o que não muda fica cinza e some do caminho. Uma lista
 * em que tudo parece igualmente importante obriga a ler as oito para achar a
 * única que mudou — que é justamente a razão de ter apertado o botão.
 */
function Comparado({ replay, rodando }: { replay: Replay | null; rodando: boolean }) {
	if (rodando && !replay) {
		return (
			<p className="mt-md text-caption-sm text-muted">
				Refazendo as mesmas perguntas com a configuração de agora…
			</p>
		);
	}
	if (!replay) return null;

	if (replay.erro) {
		return (
			<p role="alert" className="mt-md text-caption-sm text-error">
				{replay.erro}
			</p>
		);
	}

	const mudaram = replay.turnos.filter((t) => t.mudou).length;
	const custo = replay.turnos.reduce((s, t) => s + t.centavosDeDolar, 0);

	return (
		<section className="mt-lg flex flex-col gap-md border-t border-hairline-soft pt-lg">
			<div className="flex flex-wrap items-baseline justify-between gap-md">
				<h2 className="m-0 text-body-sm font-medium text-ink">
					{mudaram === 0
						? "Nada mudou nas respostas"
						: `${mudaram} ${mudaram === 1 ? "resposta mudou" : "respostas mudaram"}`}
				</h2>
				<span className="text-caption-sm tabular-nums text-muted">
					{centavos(custo)} nesta rodada
				</span>
			</div>

			{/*
			  O que ficou de fora é dito. Corte silencioso lê-se como "rodou tudo", e
			  aí a conclusão é sobre um trecho que ninguém rodou.
			*/}
			{replay.deFora > 0 && (
				<p className="m-0 text-caption-sm text-muted">
					As {replay.deFora} últimas perguntas ficaram de fora: cada turno é uma chamada ao modelo,
					e o botão foi feito para ser apertado muitas vezes.
				</p>
			)}

			<ol className="m-0 flex list-none flex-col gap-md p-0">
				{replay.turnos.map((t, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a mesma pergunta pode repetir
					<li key={i} className={t.mudou ? "" : "opacity-60"}>
						<span className="block text-caption-sm text-muted">{t.pergunta}</span>
						{t.mudou ? (
							<div className="mt-xs grid gap-sm sm:grid-cols-2">
								<Lado rotulo="Antes" texto={t.antes} apagado />
								<Lado
									rotulo="Agora"
									texto={t.depois}
									motivo={t.depois === "" ? t.motivo : undefined}
									escalou={t.acao === "escalar"}
									barrado={t.barrado}
								/>
							</div>
						) : (
							<span className="text-caption-sm text-muted">igual</span>
						)}
					</li>
				))}
			</ol>
		</section>
	);
}

function Lado({
	rotulo,
	texto,
	motivo,
	apagado,
	escalou,
	barrado,
}: {
	rotulo: string;
	texto: string;
	motivo?: string;
	apagado?: boolean;
	escalou?: boolean;
	barrado?: boolean;
}) {
	return (
		<div className="flex flex-col gap-xxs">
			<span className="text-tag font-bold uppercase tracking-[0.32px] text-muted-soft">
				{rotulo}
			</span>
			{texto ? (
				<p
					className={`m-0 rounded-md px-md py-sm text-body-sm ${
						apagado ? "bg-surface-soft text-muted" : "border border-hairline bg-surface-card"
					}`}
				>
					<Formatado texto={texto} />
				</p>
			) : (
				<p className="m-0 rounded-md border border-dashed border-hairline px-md py-sm text-caption-sm text-muted">
					<strong className="font-medium text-ink">
						{escalou ? "Passou para uma pessoa." : barrado ? "Barrado." : "Sem resposta."}
					</strong>{" "}
					{motivo}
				</p>
			)}
		</div>
	);
}

/**
 * A resposta e o raio-x dela.
 *
 * Quando o agente escala ou o guarda-corpo barra, não há bolha: há o motivo. Um
 * balão vazio faria a clínica achar que ele não respondeu por acaso.
 */
function DoAgente({ resposta }: { resposta: RespostaDoEnsaio }) {
	const saiu = resposta.texto !== "";

	return (
		<div className="flex max-w-[52ch] flex-col gap-xs">
			{saiu ? (
				<p className={`${BOLHA} rounded-bl-xs border border-hairline bg-surface-card`}>
					<Formatado texto={resposta.texto} />
				</p>
			) : (
				<p className="m-0 max-w-[52ch] rounded-md border border-hairline border-dashed px-md py-sm text-body-sm text-muted">
					<strong className="text-ink">
						{resposta.acao === "escalar" ? "Passou para uma pessoa." : "Barrado."}
					</strong>{" "}
					{resposta.motivo}
				</p>
			)}

			<details className="text-caption-sm text-muted">
				<summary className="cursor-pointer">
					{ROTULO_DA_AUTONOMIA[resposta.autonomia]}
					{resposta.tokens > 0 &&
						` · ${resposta.tokens} tokens · ${centavos(resposta.centavosDeDolar)}`}
				</summary>

				<div className="mt-xs flex flex-col gap-xs">
					<p className="m-0">
						Assunto: {resposta.classe}. {resposta.motivo}
					</p>

					{/*
					 * Quanto da conversa ela tinha na cabeça neste turno. É o número
					 * que diz se a memória está trabalhando ou se ela está respondendo
					 * no escuro — e é a coisa que se veio ensaiar.
					 */}
					{resposta.literais > 0 && (
						<p className="m-0">
							Leu {resposta.literais} {resposta.literais === 1 ? "mensagem" : "mensagens"} desta
							conversa
							{resposta.resumidas > 0 && `, mais o resumo das ${resposta.resumidas} primeiras`}.
							{resposta.resumiu && " O resumo foi reescrito agora."}
						</p>
					)}

					{resposta.exemplos > 0 && (
						<p className="m-0">
							Guiada por {resposta.exemplos} exemplo{resposta.exemplos === 1 ? "" : "s"} do jeito da
							clínica.
						</p>
					)}

					{resposta.lembrancas > 0 && (
						<p className="m-0">
							Leu {resposta.lembrancas} conversa{resposta.lembrancas === 1 ? "" : "s"} anterior
							{resposta.lembrancas === 1 ? "" : "es"} desta cliente.
						</p>
					)}

					{resposta.problemas.length > 0 && (
						<ul className="m-0 flex list-none flex-col gap-xxs p-0">
							{resposta.problemas.map((p) => (
								<li key={p.regra} className="text-error">
									{p.motivo}
								</li>
							))}
						</ul>
					)}

					{resposta.trechos.length > 0 ? (
						<ul className="m-0 flex list-none flex-col gap-xxs p-0">
							{resposta.trechos.map((t) => (
								<li key={t.id}>“{t.corpo.slice(0, 140)}…”</li>
							))}
						</ul>
					) : (
						resposta.acao === "responder" && <p className="m-0">Não achou nada no acervo.</p>
					)}
				</div>
			</details>
		</div>
	);
}

/**
 * O que aconteceria com esta resposta num WhatsApp de verdade.
 *
 * É a regra 6 dita em português. `manual` não é "ainda não liberamos": é o que
 * nenhuma quantidade de acerto libera.
 */
const ROTULO_DA_AUTONOMIA: Record<RespostaDoEnsaio["autonomia"], string> = {
	auto: "No WhatsApp, sairia sozinha",
	approve: "No WhatsApp, esperaria alguém aprovar",
	manual: "No WhatsApp, nunca sai sozinha",
};

/**
 * A bolha, com o canto de baixo cortado do lado de quem falou.
 *
 * É o detalhe que faz a tela ler como conversa em vez de lista — e ler como
 * conversa é o que permite julgar o tom. `max-w` em `ch` porque o que se está
 * avaliando é o comprimento da frase: uma resposta que ocupa a largura inteira
 * da tela aqui vai ocupar oito linhas no celular da cliente.
 */
const BOLHA = "m-0 max-w-[46ch] rounded-md px-md py-sm text-body-sm";
