import {
	estatisticasDaFicha,
	type FatosDaCliente,
	porQueUmaBarraSo,
	visitasPorMes,
} from "@pelevia/core";

/**
 * Os quatro números, cada um com a conta ao lado.
 *
 * A conta não é enfeite: um número sem conta é um oráculo, e a clínica ou
 * ignora ou confia demais. Quando o número não existe, a conta vira a
 * explicação de por que não existe — que é mais útil que um zero.
 */
export function Estatisticas({ fatos }: { fatos: FatosDaCliente }) {
	const estatisticas = estatisticasDaFicha(fatos);
	const barras = visitasPorMes(fatos.visitas);
	const licao = porQueUmaBarraSo(fatos.visitas);
	const maior = Math.max(1, ...barras.map((b) => b.visitas));

	return (
		<>
			<dl className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-lg max-w-[860px] m-0">
				{estatisticas.map((e) => (
					<div key={e.rotulo} className="border border-hairline-soft rounded-md p-lg">
						<dt className="text-micro text-muted font-medium">{e.rotulo}</dt>
						<dd className="m-0 mt-xs">
							{e.valor === null ? (
								<span className="text-title text-muted-soft">—</span>
							) : (
								<span className="text-display-sm font-medium text-ink tabular-nums">{e.valor}</span>
							)}
							{/*
							  Estimativa é rotulada como estimativa. A chance de voltar é
							  sempre uma, mesmo quando sai de dado desta clínica.
							*/}
							{e.estimativa ? (
								<span className="text-micro text-muted ml-xs">estimativa</span>
							) : null}
							<span className="block text-caption-sm text-ink-body mt-xs">{e.conta}</span>
						</dd>
					</div>
				))}
			</dl>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Visitas por mês</h2>

			{barras.length === 0 ? null : (
				<div className="flex items-end gap-xs h-[160px] max-w-[860px]">
					{barras.map((b) => (
						<div key={b.mes} className="flex-1 flex flex-col items-center gap-xxs min-w-[18px]">
							<span className="text-micro text-muted tabular-nums">
								{b.visitas > 0 ? b.visitas : ""}
							</span>
							{/*
							  Uma cor só: a paleta validada é para série, e aqui há uma
							  série. Ciclar cor por mês inventaria significado onde não há.
							*/}
							<div
								className="w-full bg-primary rounded-t-sm"
								style={{ height: `${(b.visitas / maior) * 120}px`, minHeight: "1px" }}
							/>
							<span className="text-micro text-muted-soft tabular-nums">
								{b.mes.slice(5)}/{b.mes.slice(2, 4)}
							</span>
						</div>
					))}
				</div>
			)}

			{/*
			  O estado vazio que ensina. Uma barra só não é gráfico — é retângulo.
			  Em vez de esconder, a tela diz por que aquilo é o problema.
			*/}
			{licao ? <p className="text-body-sm text-ink-body mt-md max-w-[62ch]">{licao}</p> : null}
		</>
	);
}
