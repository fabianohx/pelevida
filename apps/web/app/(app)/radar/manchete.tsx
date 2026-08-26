import { emReais } from "@pelevia/core";

/**
 * A faixa-manchete do Radar.
 *
 * A tela tinha o número mais importante do produto — quanto dinheiro está em
 * jogo hoje — escrito em treze pixels cinzas ao lado do título, e sete cards de
 * peso visual idêntico embaixo. Quem abre não lê nada em cinco segundos: lê o
 * primeiro card.
 *
 * Aqui a hierarquia é explícita. O dinheiro é a manchete; o funil da noite é a
 * prova de que ele não saiu do nada; a observação do gestor é a voz que nenhum
 * concorrente tem. Nessa ordem, e num bloco só.
 *
 * **O funil mostra a conta inteira.** "5 oportunidades" sozinho esconde o
 * trabalho: o motor avaliou trezentas e poucas e trouxe cinco. É a diferença
 * entre uma lista e um filtro — e é o número que diz por que vale confiar nele.
 */

export interface Noite {
	automaticas: number;
	retidas: number;
	bloqueadas: number;
	rodouEm: Date | null;
}

export function Manchete({
	quantos,
	totalCents,
	noite,
	relatorio,
}: {
	quantos: number;
	totalCents: number;
	noite: Noite;
	relatorio: { dia: string; corpo: string } | null;
}) {
	const avaliadas = quantos + noite.automaticas + noite.retidas + noite.bloqueadas;

	return (
		<section className="mt-base overflow-hidden rounded-lg border border-hairline bg-surface-soft">
			<div className="flex flex-wrap items-start justify-between gap-xl px-xl py-lg">
				<div>
					<Etiqueta>Em jogo hoje</Etiqueta>
					{/*
					  Sessenta e quatro pixels, que é o maior corpo do sistema. O número
					  é a tese do produto inteiro: o motor não organiza o passado, ele
					  aponta dinheiro que ainda dá para buscar.
					*/}
					<p className="m-0 mt-sm text-rating font-semibold leading-none tracking-[-1.5px] tabular-nums text-ink">
						{emReais(totalCents)}
					</p>
					<p className="m-0 mt-sm text-body-sm text-ink-body">
						em {quantos} {quantos === 1 ? "oportunidade" : "oportunidades"} esperando você
					</p>
				</div>

				{avaliadas > quantos ? (
					<Funil quantos={quantos} avaliadas={avaliadas} noite={noite} />
				) : null}
			</div>

			{relatorio !== null ? <Gestor dia={relatorio.dia} corpo={relatorio.corpo} /> : null}
		</section>
	);
}

function Etiqueta({ children }: { children: React.ReactNode }) {
	return (
		<span className="block text-badge font-semibold uppercase tracking-[0.6px] text-muted">
			{children}
		</span>
	);
}

/**
 * O funil da noite, em uma barra.
 *
 * As quatro fatias somam o que a varredura olhou. A única fatia em Rausch é a
 * que exige uma pessoa — é literalmente para onde a atenção da dona deve ir, e
 * a proporção dela contra o resto é o argumento: o motor devolve pouquíssimo
 * para decidir à mão.
 */
function Funil({
	quantos,
	avaliadas,
	noite,
}: {
	quantos: number;
	avaliadas: number;
	noite: Noite;
}) {
	const fatias = [
		{ n: quantos, rotulo: "aqui, para você", cor: "bg-primary" },
		{ n: noite.automaticas, rotulo: "saíram sozinhas", cor: "bg-ink" },
		{ n: noite.retidas, rotulo: "ficaram para amanhã", cor: "bg-border-strong" },
		{ n: noite.bloqueadas, rotulo: "não passaram no guarda-corpo", cor: "bg-hairline" },
	].filter((f) => f.n > 0);

	return (
		<div className="min-w-[280px] max-w-[380px] flex-1">
			<div className="flex items-baseline justify-between gap-md">
				<Etiqueta>A noite</Etiqueta>
				{noite.rodouEm !== null ? (
					<span className="text-micro tabular-nums text-muted">
						rodou às{" "}
						{noite.rodouEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
					</span>
				) : null}
			</div>

			<p className="m-0 mt-sm text-display-sm font-medium tabular-nums text-ink">
				{avaliadas} avaliadas
			</p>

			{/*
			  A fatia em Rausch tem largura mínima.

			  Sete de trezentas e trinta e seis é meio por cento — proporcional, ela
			  desaparece, e some justamente a fatia que a barra existe para mostrar.
			  Seis pixels de piso não mentem sobre a proporção: o resto da barra
			  continua contando a mesma história.
			*/}
			<div
				className="mt-sm flex h-[6px] gap-[2px] overflow-hidden rounded-full"
				role="img"
				aria-label={fatias.map((f) => `${f.n} ${f.rotulo}`).join(", ")}
			>
				{fatias.map((f) => (
					<span
						key={f.rotulo}
						className={`${f.cor} min-w-[6px] first:rounded-l-full last:rounded-r-full`}
						style={{ flexGrow: f.n }}
					/>
				))}
			</div>

			<ul className="m-0 mt-md flex list-none flex-col gap-xxs p-0" aria-hidden="true">
				{fatias.map((f) => (
					<li key={f.rotulo} className="flex items-center gap-sm text-micro text-muted">
						<span className={`h-[8px] w-[8px] flex-none rounded-full ${f.cor}`} />
						<b className="font-semibold tabular-nums text-ink-body">{f.n}</b> {f.rotulo}
					</li>
				))}
			</ul>
		</div>
	);
}

/**
 * O que o gestor observou.
 *
 * Continua acima dos cards e continua colapsado na primeira frase — quem abre o
 * Radar de manhã veio decidir, não ler análise. O que mudou é o lugar: dentro
 * da manchete, separado por um filete, em vez de uma caixa cinza solta que
 * parecia aviso legal.
 *
 * `<details>` e não estado em React: funciona sem JavaScript, o leitor de tela
 * já sabe anunciar, e o teclado já sabe abrir.
 */
function Gestor({ dia, corpo }: { dia: string; corpo: string }) {
	const corte = corpo.indexOf(". ");
	const primeira = corte > 0 ? corpo.slice(0, corte + 1) : corpo;
	const resto = corte > 0 ? corpo.slice(corte + 1).trim() : "";

	return (
		<div className="border-t border-hairline px-xl py-md">
			<div className="flex items-baseline justify-between gap-md">
				<Etiqueta>O gestor notou</Etiqueta>
				<span className="text-micro tabular-nums text-muted">{dia}</span>
			</div>

			{resto === "" ? (
				<p className="m-0 mt-sm text-body-sm text-ink-body">{primeira}</p>
			) : (
				<details className="group mt-sm">
					<summary className="cursor-pointer list-none text-body-sm text-ink-body marker:hidden">
						{primeira}{" "}
						<span className="whitespace-nowrap font-medium text-ink underline group-open:hidden">
							ler o resto
						</span>
					</summary>
					<p className="mb-0 mt-sm text-body-sm text-ink-body">{resto}</p>
				</details>
			)}
		</div>
	);
}
