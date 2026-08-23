import { escalaDe, totaisPorPosicao } from "./escala";
import { pintar, type SerieCrua } from "./paleta";

/**
 * Barras verticais, uma medida.
 *
 * **Uma medida.** Não existe `eixoDireito`, `segundaSerie` nem `medidaB`: dois
 * eixos no mesmo gráfico deixam o autor escolher onde as linhas se cruzam, e
 * a leitora acredita no cruzamento. Duas medidas de escala diferente são dois
 * gráficos, e o layout do painel foi feito para isso ser barato.
 *
 * Sem biblioteca: SVG e tokens. Uma biblioteca de gráficos traria a escala
 * dela, a paleta dela e o eixo duplo dela — as três coisas que este arquivo
 * existe para não ter.
 */

export interface BarrasProps {
	titulo: string;
	/** O total do período, já formatado. Some se não fizer sentido somar. */
	total?: string;
	/** Uma linha curta explicando de onde saiu o número. */
	nota?: string;
	rotulos: string[];
	series: SerieCrua[];
	/** Como escrever um valor do eixo. Reais, contagem, o que for. */
	formatar: (v: number) => string;
	altura?: number;
}

export function Barras({
	titulo,
	total,
	nota,
	rotulos,
	series,
	formatar,
	altura = 180,
}: BarrasProps) {
	const pintadas = pintar(series);
	const empilhado = pintadas.length > 1;
	const escala = escalaDe(empilhado ? totaisPorPosicao(pintadas) : (pintadas[0]?.valores ?? []));

	return (
		<figure className="border border-hairline-soft rounded-md bg-canvas m-0">
			<figcaption className="flex items-baseline gap-md px-lg pt-base pb-md">
				<h4 className="text-title font-semibold m-0">{titulo}</h4>
				{total ? (
					<span className="ml-auto text-display-sm font-semibold tabular-nums tracking-[-0.18px]">
						{total}
					</span>
				) : null}
			</figcaption>
			{nota ? <p className="px-lg -mt-sm mb-md text-caption-sm text-muted">{nota}</p> : null}

			{/* Legenda a partir de duas séries. Com uma, ela repetiria o título. */}
			{pintadas.length > 1 ? (
				<div className="flex flex-wrap gap-x-base gap-y-md px-lg pb-base">
					{pintadas.map((s) => (
						<span
							key={s.chave}
							className="inline-flex items-center gap-sm text-caption-sm text-muted"
						>
							<i
								aria-hidden
								className="w-[10px] h-[10px] rounded-xs flex-none"
								style={{ background: s.cor }}
							/>
							{s.rotulo}
						</span>
					))}
				</div>
			) : null}

			<div className="px-lg pb-lg">
				<div className="flex gap-sm" style={{ height: altura }}>
					{/* O eixo escrito. Sem ele a barra é um retângulo bonito. */}
					<div className="flex flex-col justify-between text-micro text-muted tabular-nums pr-xs">
						{[...escala.marcas].reverse().map((m) => (
							<span key={m}>{formatar(m)}</span>
						))}
					</div>

					<div className="flex-1 flex items-end gap-xs border-l border-b border-axis pl-xs">
						{rotulos.map((rotulo, i) => (
							<div key={rotulo} className="flex-1 flex flex-col justify-end h-full min-w-[8px]">
								{pintadas.map((s) => {
									const v = s.valores[i] ?? 0;
									if (v === 0) return null;
									return (
										<div
											key={s.chave}
											title={`${s.rotulo}: ${formatar(v)}`}
											style={{ height: `${escala.fracao(v) * 100}%`, background: s.cor }}
											className="w-full first:rounded-t-sm"
										/>
									);
								})}
							</div>
						))}
					</div>
				</div>

				<div className="flex gap-xs mt-xxs pl-[calc(var(--spacing-sm)+var(--spacing-xs))]">
					{rotulos.map((r) => (
						<span
							key={r}
							className="flex-1 text-micro text-muted-soft tabular-nums text-center truncate"
						>
							{r}
						</span>
					))}
				</div>
			</div>
		</figure>
	);
}
