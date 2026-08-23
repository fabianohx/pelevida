import {
	type CelulaDoMes,
	type GradeDaSemana,
	hora,
	type ProfissionalNaLegenda,
} from "@pelevia/core";
import Link from "next/link";

/**
 * Semana e mês, em CSS grid.
 *
 * Sem Schedule-X: o critério da task pede "nenhum padrão da biblioteca
 * sobrevive", e o que restaria dela é posicionamento — que aqui é
 * `grid-row: span` — mais arrastar-e-soltar, que não está em critério nenhum.
 * O mês nem é agenda: é mapa de calor. Ver `DECISOES.md`.
 */

/** Uma linha da grade por 15 minutos: cabe consulta curta sem sumir. */
const MIN_POR_LINHA = 15;
const ALTURA_DA_LINHA = 14; // px

const FUNDO: Record<string, string> = {
	"chart-1": "bg-chart-1",
	"chart-2": "bg-chart-2",
	"chart-3": "bg-chart-3",
	"chart-4": "bg-chart-4",
	"chart-5": "bg-chart-5",
	outros: "bg-muted",
};

const DIAS_CURTOS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

export function Legenda({ profissionais }: { profissionais: ProfissionalNaLegenda[] }) {
	return (
		<div className="flex flex-wrap items-center gap-md mt-md">
			{profissionais.map((p) => (
				<span key={p.id} className="inline-flex items-center gap-sm text-caption-sm text-muted">
					<i className={`size-md rounded-xs ${FUNDO[p.cor] ?? FUNDO.outros}`} aria-hidden />
					{p.nome}
					{/* A sigla também aparece dentro de cada bloco: a cor nunca é o
					    único portador de sentido. */}
					<span className="text-micro text-muted-soft">({p.sigla})</span>
				</span>
			))}
			<span className="inline-flex items-center gap-sm text-caption-sm text-muted">
				<i className="size-md rounded-xs bg-surface-strong border border-hairline" aria-hidden />
				Bloqueio do Google
			</span>
			<span className="inline-flex items-center gap-sm text-caption-sm text-muted">
				<i className="size-md rounded-xs border border-dashed border-border-strong" aria-hidden />
				Vaga aberta
			</span>
		</div>
	);
}

export function Semana({
	grade,
	profissionais,
}: {
	grade: GradeDaSemana;
	profissionais: ProfissionalNaLegenda[];
}) {
	const porId = new Map(profissionais.map((p) => [p.id, p]));
	const linhas = ((grade.ultimaHora - grade.primeiraHora) * 60) / MIN_POR_LINHA;
	const horas = Array.from(
		{ length: grade.ultimaHora - grade.primeiraHora },
		(_, i) => grade.primeiraHora + i,
	);

	return (
		<div className="mt-lg overflow-x-auto">
			<div className="min-w-[860px]">
				<div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-hairline">
					<span />
					{grade.dias.map((d, i) => (
						<span key={d} className="text-micro text-muted font-medium pb-sm">
							{DIAS_CURTOS[i]} {Number(d.slice(8))}
						</span>
					))}
				</div>

				<div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
					<div
						className="grid"
						style={{
							gridTemplateRows: `repeat(${horas.length}, ${(60 / MIN_POR_LINHA) * ALTURA_DA_LINHA}px)`,
						}}
					>
						{horas.map((h) => (
							<span key={h} className="text-micro text-muted-soft tabular-nums pt-xxs">
								{String(h).padStart(2, "0")}:00
							</span>
						))}
					</div>

					{grade.dias.map((d, coluna) => (
						<div
							key={d}
							className="relative grid border-l border-hairline-soft"
							style={{ gridTemplateRows: `repeat(${linhas}, ${ALTURA_DA_LINHA}px)` }}
						>
							{/* Fio de hora cheia, para a leitura vertical existir. */}
							{horas.map((h, i) => (
								<span
									key={h}
									className="border-t border-hairline-soft col-start-1"
									style={{
										gridRow: `${i * (60 / MIN_POR_LINHA) + 1} / span ${60 / MIN_POR_LINHA}`,
									}}
									aria-hidden
								/>
							))}

							{grade.posicoes
								.filter((p) => p.coluna === coluna)
								.map((p) => {
									const prof = porId.get(p.item.professionalId);
									const inicio = Math.floor(p.deslocamentoMin / MIN_POR_LINHA) + 1;
									const span = Math.max(1, Math.round(p.duracaoMin / MIN_POR_LINHA));
									const estilo = { gridRow: `${inicio} / span ${span}` } as const;

									if (p.item.tipo === "bloqueio") {
										return (
											<span
												key={p.item.id}
												style={estilo}
												title={`Bloqueio · ${prof?.nome ?? ""}`}
												className="col-start-1 mx-xxs rounded-xs bg-surface-strong border border-hairline
												           text-micro text-muted px-xxs overflow-hidden"
											>
												Bloqueio
											</span>
										);
									}

									if (p.item.tipo === "vaga") {
										return (
											<span
												key={p.item.id}
												style={estilo}
												className="col-start-1 mx-xxs rounded-xs border border-dashed border-border-strong
												           text-micro text-muted px-xxs overflow-hidden"
											>
												Vaga
											</span>
										);
									}

									return (
										<span
											key={p.item.id}
											style={estilo}
											title={`${hora(p.item.startsAt)} · ${p.item.rotulo} · ${prof?.nome ?? ""}`}
											className={`col-start-1 mx-xxs rounded-xs px-xxs overflow-hidden
											            text-micro text-on-primary ${FUNDO[prof?.cor ?? "outros"]}`}
										>
											{prof?.sigla} {p.item.rotulo}
										</span>
									);
								})}
						</div>
					))}
				</div>
			</div>
			<Legenda profissionais={profissionais} />
		</div>
	);
}

/**
 * A escala de intensidade.
 *
 * Rampa neutra, e não tons de Rausch: a voltagem é uma só no sistema inteiro, e
 * um mês tingido de vermelho competiria com tudo que de fato exige ação.
 */
const INTENSIDADE: Record<number, string> = {
	0: "bg-canvas",
	1: "bg-surface-soft",
	2: "bg-surface-strong",
	3: "bg-hairline",
	4: "bg-border-strong",
};

export function Mes({ celulas }: { celulas: CelulaDoMes[] }) {
	return (
		<div className="mt-lg max-w-[720px]">
			<div className="grid grid-cols-7 gap-xxs">
				{DIAS_CURTOS.map((d) => (
					<span key={d} className="text-micro text-muted font-medium pb-xs">
						{d}
					</span>
				))}
				{celulas.map((c) => (
					<Link
						key={c.iso}
						href={`/agenda?dia=${c.iso}`}
						className={`h-row-roomy rounded-xs border border-hairline-soft p-xs
						            flex flex-col justify-between hover:border-border-strong transition-colors
						            ${INTENSIDADE[c.intensidade]} ${c.doMes ? "" : "opacity-40"}`}
					>
						<span className="text-micro text-ink tabular-nums">{Number(c.iso.slice(8))}</span>
						{/* O número fica na célula: a intensidade sozinha diria pouco
						    para quem não distingue quatro cinzas. */}
						{c.atendimentos > 0 || c.vagas > 0 ? (
							<span className="text-micro text-ink-body tabular-nums">
								{c.atendimentos}
								{c.vagas > 0 ? <span className="text-muted"> · {c.vagas} vaga</span> : null}
							</span>
						) : null}
					</Link>
				))}
			</div>
			<p className="text-caption-sm text-muted mt-md max-w-[62ch]">
				A intensidade da célula mostra a ocupação do dia, comparada ao dia mais cheio deste mês.
				<b className="text-ink"> Dia claro é dia com buraco</b> — e é onde o Radar vai procurar quem
				chamar.
			</p>
		</div>
	);
}
