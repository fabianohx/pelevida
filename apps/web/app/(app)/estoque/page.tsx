import { comClinica } from "@pelevia/app-kit";
import {
	type Atencao,
	atencaoDoLote,
	emReais,
	fraseDoLote,
	type Lote,
	manchetes,
} from "@pelevia/core";
import { lerLotes, lerProdutos } from "@pelevia/tenancy";
import { Ajustar, Entrada, Importar } from "./formulario";

export const metadata = { title: "Estoque · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * Estoque.
 *
 * Três manchetes acima da lista, e a lista agrupada por atenção. Coluna se
 * procura; manchete se vê. Toxina que acabou descoberta na hora do atendimento
 * é uma cliente remarcada, e um lote vencendo em três semanas é dinheiro com
 * prazo — nenhum dos dois pode estar abaixo da dobra.
 */

const ROTULO: Record<Atencao, string> = {
	acabou: "Acabou",
	vencido: "Vencido",
	vence: "Vence em breve",
	acabando: "Acabando",
	ok: "Em ordem",
};

/**
 * A ordem dos grupos na tela.
 *
 * `Record` e não array: com array, uma atenção nova ganha rótulo em `ROTULO`
 * (que o TypeScript exige) mas não entra aqui — e o grupo é calculado, tem
 * nome, e nunca aparece. Aqui o build cobra as duas coisas.
 */
const ORDEM: Record<Atencao, number> = {
	acabou: 0,
	vencido: 1,
	vence: 2,
	acabando: 3,
	ok: 4,
};

const GRUPOS: readonly Atencao[] = (Object.keys(ORDEM) as Atencao[]).sort(
	(a, b) => ORDEM[a] - ORDEM[b],
);

export default async function Estoque() {
	const hoje = new Date();
	const { lotes, produtos } = await comClinica("finance.read", async (tx) => ({
		lotes: await lerLotes(tx),
		produtos: await lerProdutos(tx),
	}));

	const m = manchetes(lotes, hoje);
	const grupos = new Map<Atencao, Lote[]>();
	for (const l of lotes) {
		const a = atencaoDoLote(l, hoje);
		grupos.set(a, [...(grupos.get(a) ?? []), l]);
	}

	return (
		<>
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Estoque</h1>

			<section className="mt-lg flex flex-wrap gap-md">
				<Manchete numero={m.acabou} rotulo="Produtos que acabaram" alerta />
				<Manchete numero={m.acabando} rotulo="Produtos acabando" />
				<Manchete numero={m.vence} rotulo="Produtos vencendo em 60 dias" />
			</section>

			<section className="mt-section max-w-[980px]">
				{lotes.length === 0 ? (
					<p className="text-body-sm text-muted">Nenhum lote cadastrado.</p>
				) : (
					GRUPOS.filter((a) => (grupos.get(a)?.length ?? 0) > 0).map((a) => (
						<div key={a} className="mb-xl">
							<h2 className="mb-md mt-0 text-display-sm font-medium">
								{ROTULO[a]}{" "}
								<span className="text-caption-sm font-normal text-muted">
									{grupos.get(a)?.length}
								</span>
							</h2>
							<table className="w-full border-collapse">
								<thead>
									<tr className="border-b border-hairline text-left">
										<th className={TH}>Produto</th>
										<th className={TH}>Lote</th>
										<th className={TH}>Situação</th>
										<th className={`${TH} text-right`}>Custo</th>
										<th className={`${TH} w-[280px]`}>Ajuste</th>
									</tr>
								</thead>
								<tbody>
									{(grupos.get(a) ?? []).map((l) => (
										<tr key={l.id} className="border-b border-hairline">
											<td className={TD}>{l.produto}</td>
											<td className={`${TD} tabular-nums`}>{l.codigo}</td>
											<td className={TD}>{fraseDoLote(l, hoje)}</td>
											<td className={`${TD} text-right tabular-nums`}>
												{l.custoUnitarioCents === null ? "—" : emReais(l.custoUnitarioCents)}
											</td>
											<td className={TD}>
												<Ajustar lotId={l.id} />
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					))
				)}
			</section>

			<section className="mt-section grid max-w-[980px] gap-section md:grid-cols-2">
				<div>
					<h2 className="mb-md mt-0 text-display-sm font-medium">Nova entrada</h2>
					<Entrada produtos={produtos} />
				</div>
				<div>
					<h2 className="mb-md mt-0 text-display-sm font-medium">Planilha</h2>
					<Importar />
				</div>
			</section>
		</>
	);
}

/**
 * A manchete.
 *
 * Zero também aparece, em cinza. Esconder o "0 acabou" faria a ausência do
 * número ser lida como "não conferi" em vez de "está tudo certo".
 */
function Manchete({
	numero,
	rotulo,
	alerta = false,
}: {
	numero: number;
	rotulo: string;
	alerta?: boolean;
}) {
	const acesa = numero > 0;
	return (
		<div
			className={`min-w-[180px] rounded-md border px-lg py-md ${
				acesa && alerta ? "border-error" : "border-hairline"
			}`}
		>
			<p
				className={`m-0 text-display-lg font-semibold tabular-nums ${
					acesa ? "text-ink" : "text-muted"
				}`}
			>
				{numero}
			</p>
			<p className="m-0 text-caption-sm text-muted">{rotulo}</p>
		</div>
	);
}

const TH = "py-sm pr-md text-caption-sm font-normal text-muted";
const TD = "py-md pr-md align-top";
