import { comClinica } from "@pelevia/app-kit";
import { dia as diaDe, emReais, hora, instanteLocal } from "@pelevia/core";
import {
	lerCatalogoDoCaixa,
	lerClientesParaVenda,
	lerVendas,
	lerVitrine,
	receitaDoPeriodo,
} from "@pelevia/tenancy";
import Link from "next/link";
import { Caixa, Cancelar } from "./formulario";
import { Vitrine } from "./vitrine";

export const metadata = { title: "Caixa · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O caixa do dia.
 *
 * A lista mostra **tudo**, inclusive o que foi cancelado, com o motivo. O total
 * mostra só o que é receita. Esconder o cancelamento faria o dia parecer menor
 * sem explicação, e a primeira pergunta de quem fecha o caixa é sempre "cadê
 * aquela venda".
 */
export default async function CaixaDoDia({
	searchParams,
}: {
	searchParams: Promise<{ dia?: string }>;
}) {
	const { dia: diaParam } = await searchParams;
	const hoje = diaDe(new Date());
	const alvo = /^\d{4}-\d{2}-\d{2}$/.test(diaParam ?? "") ? (diaParam as string) : hoje;
	const inicio = instanteLocal(alvo, "00:00");
	const fim = instanteLocal(somarDias(alvo, 1), "00:00");

	const { clientes, catalogo, vendas, receita, combos } = await comClinica(
		"pos.sell",
		async (tx) => ({
			clientes: await lerClientesParaVenda(tx),
			catalogo: await lerCatalogoDoCaixa(tx),
			vendas: await lerVendas(tx, inicio, fim),
			receita: await receitaDoPeriodo(tx, inicio, fim),
			combos: await lerVitrine(tx),
		}),
	);

	const canceladas = vendas.filter((v) => v.status !== "confirmed");

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Caixa</h1>
				<span className="text-caption-sm text-muted">{resumo(receita, canceladas.length)}</span>
				<Link href="/caixa/painel" className="ml-auto text-caption-sm text-muted hover:text-ink">
					Painel →
				</Link>
			</div>

			<section className="mt-xl max-w-[980px]">
				<Caixa clientes={clientes} catalogo={catalogo} />
			</section>

			<Vitrine combos={combos} clientes={clientes} />

			<section className="mt-section max-w-[980px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Vendas do dia</h2>
				{vendas.length === 0 ? (
					<p className="text-body-sm text-muted">Nenhuma venda registrada.</p>
				) : (
					<table className="w-full border-collapse">
						<thead>
							<tr className="border-b border-hairline text-left">
								<th className={TH}>Hora</th>
								<th className={TH}>Cliente</th>
								<th className={TH}>Itens</th>
								<th className={`${TH} text-right`}>Desconto</th>
								<th className={`${TH} text-right`}>Total</th>
								<th className={TH}>&nbsp;</th>
							</tr>
						</thead>
						<tbody>
							{vendas.map((v) => (
								<tr key={v.id} className="border-b border-hairline">
									<td className={`${TD} tabular-nums`}>{hora(v.soldAt)}</td>
									<td className={TD}>{v.cliente}</td>
									<td className={TD}>{v.itens}</td>
									<td className={`${TD} text-right tabular-nums`}>
										{v.descontoCents > 0 ? emReais(v.descontoCents) : "—"}
									</td>
									<td
										className={`${TD} text-right tabular-nums ${
											v.status === "confirmed" ? "" : "text-muted line-through"
										}`}
									>
										{emReais(v.liquidoCents)}
									</td>
									<td className={TD}>
										{v.status === "confirmed" ? (
											<Cancelar saleId={v.id} />
										) : (
											<span className="text-caption-sm text-muted">
												{v.status === "cancelled" ? "Cancelada" : "Suspensa"}
											</span>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</section>
		</>
	);
}

/**
 * O total do dia, com a conta à mostra.
 *
 * Quando há cancelamento, o número de vendas canceladas aparece junto — senão o
 * total de hoje contra o de ontem vira um mistério.
 */
function resumo(
	receita: { liquidoCents: number; vendas: number; descontoCents: number },
	canceladas: number,
): string {
	if (receita.vendas === 0 && canceladas === 0) return "Nada vendido ainda.";
	const partes = [
		`${emReais(receita.liquidoCents)} em ${receita.vendas} ${
			receita.vendas === 1 ? "venda" : "vendas"
		}`,
	];
	if (receita.descontoCents > 0) partes.push(`${emReais(receita.descontoCents)} de desconto`);
	if (canceladas > 0) {
		partes.push(`${canceladas} ${canceladas === 1 ? "cancelada" : "canceladas"} fora do total`);
	}
	return partes.join(" · ");
}

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

const TH = "py-sm text-caption-sm font-normal text-muted";
const TD = "py-md pr-md";
