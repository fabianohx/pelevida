import { comClinica } from "@pelevia/app-kit";
import { ANOS_RETENCAO_PRONTUARIO } from "@pelevia/core";
import { Pedidos } from "./pedidos";

export const metadata = { title: "Privacidade · Pelevia" };

const TIPO: Record<string, string> = {
	access: "acesso",
	correction: "correção",
	deletion: "exclusão",
	portability: "portabilidade",
};

export default async function Privacidade() {
	const { clientes, pedidos } = await comClinica("lgpd.handleRequest", async (tx) => ({
		clientes: await tx
			.selectFrom("clients")
			.select(["id", "name", "anonymized_at"])
			.orderBy("name")
			.limit(200)
			.execute(),
		pedidos: await tx
			.selectFrom("data_subject_requests")
			.select(["id", "protocol", "kind", "status", "requested_at", "outcome"])
			.orderBy("requested_at", "desc")
			.limit(50)
			.execute(),
	}));

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Privacidade</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Os quatro direitos da LGPD atendidos aqui, com protocolo. A exclusão é a única que decide:
				se existe prontuário dentro da guarda de {ANOS_RETENCAO_PRONTUARIO} anos do conselho, o
				identificador é apagado e o histórico clínico continua guardado sem dono — e a tela diz qual
				dos dois aconteceu.
			</p>

			<Pedidos
				clientes={clientes.map((c) => ({
					id: c.id,
					nome: c.name,
					anonimizada: c.anonymized_at !== null,
				}))}
			/>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Pedidos atendidos</h2>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className="text-left text-micro text-muted font-medium py-sm">Protocolo</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Tipo</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Quando</th>
						<th className="text-left text-micro text-muted font-medium py-sm">O que aconteceu</th>
					</tr>
				</thead>
				<tbody>
					{pedidos.map((p) => (
						<tr key={p.id} className="border-b border-hairline-soft align-top">
							<td className="py-md text-caption-sm text-ink tabular-nums whitespace-nowrap">
								{p.protocol}
							</td>
							<td className="py-md text-caption-sm text-ink-body">{TIPO[p.kind] ?? p.kind}</td>
							<td className="py-md text-caption-sm text-muted tabular-nums whitespace-nowrap">
								{new Date(p.requested_at).toLocaleDateString("pt-BR")}
							</td>
							<td className="py-md text-caption-sm text-ink-body max-w-[42ch]">{p.outcome}</td>
						</tr>
					))}
					{pedidos.length === 0 ? (
						<tr>
							<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
								Nenhum pedido ainda.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>
		</>
	);
}
