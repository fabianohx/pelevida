import { comClinica } from "@pelevia/app-kit";
import { ESTADOS_EM_ANDAMENTO } from "@pelevia/core";
import { type EstadoDaFonte, lerAcervo } from "@pelevia/tenancy";
import Link from "next/link";
import {
	AdicionarFaq,
	AdicionarLink,
	EnviarDocumento,
	Reindexar,
} from "../../../../(app)/base/formulario";
import { agenteAberto } from "../../../estado";

export const metadata = { title: "Conhecimento · Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O material que **só este agente** lê.
 *
 * Duas camadas, e a tela diz isso na primeira linha: ele lê a Base de IA da
 * clínica inteira mais o que estiver aqui. Sem essa frase, a dona sobe o mesmo
 * PDF em três agentes — e depois paga por ele três vezes, em três reindexações.
 *
 * Os formulários são **os mesmos** de `/base`, com um campo escondido dizendo a
 * camada. Uma segunda cópia deles divergiria, e a que divergisse seria esta.
 */
const ESTADO: Record<EstadoDaFonte, string> = {
	pending: "Na fila",
	fetching: "Lendo",
	classified: "Classificando",
	indexed: "Pronta",
	quarantined: "Em quarentena",
	failed: "Falhou",
};

const EM_ANDAMENTO: ReadonlySet<EstadoDaFonte> = new Set(ESTADOS_EM_ANDAMENTO);

export default async function Conhecimento({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const agente = await agenteAberto(id);

	/** Só a camada dele. A da clínica tem tela própria, e é onde se mexe nela. */
	const fontes = await comClinica("corpus.read", (tx) => lerAcervo(tx, agente.id));

	return (
		<div className="flex max-w-[880px] flex-col gap-section">
			<p className="m-0 max-w-[620px] text-caption-sm text-muted">
				Ele lê a{" "}
				<Link href="/base" className="text-legal-link">
					Base de IA
				</Link>{" "}
				da clínica <strong className="font-medium text-ink">mais</strong> o que estiver aqui. Só
				suba nesta seção o que for deste agente e de mais ninguém — o resto vale mais na Base.
			</p>

			<section className="flex flex-col gap-md">
				<h2 className="m-0 text-display-sm font-medium">Só deste agente</h2>
				{fontes.length === 0 ? (
					<p className="m-0 text-body-sm text-muted">
						Nada ainda. Ele responde com a Base de IA da clínica.
					</p>
				) : (
					<table className="w-full max-w-[860px] border-collapse">
						<thead>
							<tr className="border-b border-hairline">
								<th className="py-sm text-left text-micro font-medium text-muted">O quê</th>
								<th className="py-sm text-left text-micro font-medium text-muted">Situação</th>
								<th className="py-sm text-left text-micro font-medium text-muted">Trechos</th>
								<th className="py-sm text-left text-micro font-medium text-muted" />
							</tr>
						</thead>
						<tbody>
							{fontes.map((f) => (
								<tr key={f.id} className="border-b border-hairline-soft align-top">
									<td className="py-md text-caption-sm text-ink">
										{f.titulo}
										<span className="block text-micro text-muted">{f.especie}</span>
									</td>
									<td className="py-md text-caption-sm text-ink-body">
										{ESTADO[f.estado]}
										{f.detalhe ? (
											<span className="block max-w-[38ch] text-micro text-muted">{f.detalhe}</span>
										) : null}
									</td>
									<td className="py-md text-caption-sm tabular-nums text-ink-body">{f.trechos}</td>
									<td className="py-md">
										<Reindexar
											sourceId={f.id}
											desabilitado={EM_ANDAMENTO.has(f.estado)}
											agentId={agente.id}
										/>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</section>

			<section className="flex flex-col gap-md">
				<h2 className="m-0 text-display-sm font-medium">Acrescentar</h2>
				<div className="grid items-start gap-lg md:grid-cols-2">
					<AdicionarFaq agentId={agente.id} />
					<AdicionarLink agentId={agente.id} />
					<EnviarDocumento agentId={agente.id} />
				</div>
			</section>
		</div>
	);
}
