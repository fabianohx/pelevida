import { escalaDe, totaisPorPosicao } from "./escala";
import { pintar, type SerieCrua } from "./paleta";

/**
 * Quantos rótulos cabem no eixo de baixo.
 *
 * Oito é o teto de leitura de um eixo de tempo estreito. Acima disso os
 * rótulos se encostam, e rótulo encostado não é lido — é ruído com aparência
 * de dado.
 */
const ROTULOS_NO_EIXO = 8;

/**
 * Se a posição ganha rótulo.
 *
 * Primeiro e último sempre, porque são eles que dizem qual é o período. O meio
 * é dividido em passos iguais a partir do fim — assim o último não fica colado
 * no penúltimo escolhido, que é o defeito da divisão a partir do começo.
 */
function mostrar(i: number, total: number): boolean {
	if (total <= ROTULOS_NO_EIXO) return true;
	if (i === 0 || i === total - 1) return true;
	const passo = Math.ceil((total - 1) / (ROTULOS_NO_EIXO - 1));
	return (total - 1 - i) % passo === 0;
}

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
		<figure
			className="m-0 rounded-md border border-hairline-soft bg-canvas transition-shadow
			           hover:border-hairline hover:shadow-card"
		>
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

				{/*
				  O eixo de baixo é **raleado**, não truncado.

				  Trinta dias em seiscentos pixels dão vinte pixels por rótulo, e
				  `truncate` transformava `23/07` em `2.` — o eixo virava uma fileira
				  de pontos. Mostrar um a cada N é o que qualquer eixo de tempo faz, e
				  o primeiro e o último aparecem sempre: são eles que dizem qual é o
				  período.

				  A posição continua sendo a do balde. O rótulo é absoluto dentro da
				  fatia dele, então um texto mais largo que a fatia não empurra os
				  vizinhos — ele passa por cima do espaço vazio de quem foi raleado.
				*/}
				<div className="flex gap-xs mt-xxs pl-[calc(var(--spacing-sm)+var(--spacing-xs))]">
					{rotulos.map((r, i) => (
						/* A altura é do próprio rótulo: o texto é absoluto e não ocupa espaço. */
						<span key={r} className="relative block h-[15px] min-w-0 flex-1">
							{mostrar(i, rotulos.length) ? (
								<span
									className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-micro
									           text-muted-soft tabular-nums"
								>
									{r}
								</span>
							) : null}
						</span>
					))}
				</div>
			</div>
		</figure>
	);
}
