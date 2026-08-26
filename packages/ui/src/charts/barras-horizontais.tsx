import { escalaDe } from "./escala";
import { PALETA } from "./paleta";

/**
 * Barras horizontais — o gráfico de ranking.
 *
 * **Rótulo direto na barra, nunca legenda.** Numa horizontal cada barra é uma
 * entidade, e uma legenda obrigaria a leitora a ir e voltar entre a cor e o
 * nome para cada linha. O nome fica ao lado, o número na ponta.
 *
 * Por isso também a cor é uma só: a distinção já está no eixo. Cinco cores num
 * ranking sugeririam cinco categorias que não existem.
 */

export interface Fatia {
	chave: string;
	rotulo: string;
	valor: number;
}

export interface BarrasHorizontaisProps {
	titulo: string;
	total?: string;
	nota?: string;
	fatias: Fatia[];
	formatar: (v: number) => string;
	/** Quantas linhas mostrar. O resto vira uma linha de resto, com a contagem. */
	teto?: number;
}

export function BarrasHorizontais({
	titulo,
	total,
	nota,
	fatias,
	formatar,
	teto = 8,
}: BarrasHorizontaisProps) {
	const ordenadas = [...fatias].sort((a, b) => b.valor - a.valor);
	const dentro = ordenadas.slice(0, teto);
	const fora = ordenadas.slice(teto);
	const escala = escalaDe(dentro.map((f) => f.valor));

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

			<div className="px-lg pb-lg flex flex-col gap-sm">
				{dentro.map((f) => (
					<div
						key={f.chave}
						className="grid grid-cols-[minmax(0,140px)_1fr_auto] items-center gap-sm"
					>
						{/* O rótulo direto, do lado da barra. */}
						<span className="text-caption-sm text-ink-body truncate" title={f.rotulo}>
							{f.rotulo}
						</span>
						<div className="h-[14px] bg-surface-soft rounded-xs overflow-hidden">
							<div
								className="h-full rounded-xs"
								style={{
									width: `${escala.fracao(f.valor) * 100}%`,
									background: PALETA[0],
									minWidth: f.valor > 0 ? "2px" : "0",
								}}
							/>
						</div>
						<span className="text-caption-sm text-ink tabular-nums">{formatar(f.valor)}</span>
					</div>
				))}

				{/*
				  O resto aparece como número, não some. Um ranking que corta em
				  oito sem dizer quantos ficaram de fora deixa a clínica achando
				  que oito é tudo que ela vende.
				*/}
				{fora.length > 0 ? (
					<p className="text-caption-sm text-muted m-0 mt-xs">
						mais {fora.length} {fora.length === 1 ? "item" : "itens"} somando{" "}
						{formatar(fora.reduce((a, f) => a + f.valor, 0))}
					</p>
				) : null}

				{dentro.length === 0 ? (
					<p className="text-body-sm text-muted m-0">Nada no período.</p>
				) : null}
			</div>
		</figure>
	);
}
