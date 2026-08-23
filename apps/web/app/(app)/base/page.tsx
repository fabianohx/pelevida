import { comClinica } from "@pelevia/app-kit";
import {
	type ClasseDePrivacidade,
	type EstadoDaFonte,
	type FonteDoAcervo,
	lerAcervo,
} from "@pelevia/tenancy";
import { Reindexar } from "./formulario";

export const metadata = { title: "Base de IA · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O acervo global: prompt-mestre, links e documentos.
 *
 * Cada fonte mostra **o estado e a classe de privacidade**. Uma fonte sensível
 * diz que é sensível, em vez de simplesmente não aparecer na recuperação — o
 * silêncio é a pior explicação possível para "por que o agente não sabe disso?".
 */

const ESTADO: Record<EstadoDaFonte, string> = {
	pending: "Na fila",
	indexing: "Lendo",
	ready: "Pronta",
	quarantined: "Em quarentena",
	failed: "Falhou",
};

const PRIVACIDADE: Record<ClasseDePrivacidade, string> = {
	public: "Pode ser usada nas mensagens",
	internal: "Só para uso interno",
	sensitive: "Sensível — nunca vai para o modelo",
	unclassified: "Ainda não classificada",
};

export default async function Base() {
	const fontes = await comClinica("corpus.read", (tx) => lerAcervo(tx, null));

	const prompt = fontes.find((f) => f.especie === "prompt");
	const links = fontes.filter((f) => f.especie === "link");
	const documentos = fontes.filter((f) => f.especie === "document");
	const emQuarentena = fontes.filter((f) => f.estado === "quarantined");

	return (
		<>
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Base de IA</h1>
			<p className="mt-xs max-w-[620px] text-caption-sm text-muted">
				O que todo agente da clínica sabe. O prompt-mestre define o tom; links e documentos entram
				como referência.
			</p>

			{emQuarentena.length > 0 && (
				<section className="mt-lg max-w-[720px] rounded-md border border-error px-lg py-md">
					<p className="m-0 text-body-sm text-ink">
						{emQuarentena.length} {emQuarentena.length === 1 ? "fonte precisa" : "fontes precisam"}{" "}
						de atenção.
					</p>
					<p className="mt-xs text-caption-sm text-muted">
						Elas não estão sendo usadas pelos agentes até você resolver.
					</p>
				</section>
			)}

			<section className="mt-section max-w-[860px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Prompt-mestre</h2>
				{prompt ? (
					<p className="whitespace-pre-wrap rounded-md border border-hairline bg-surface-card p-lg text-body-sm">
						{prompt.corpo}
					</p>
				) : (
					<p className="text-body-sm text-muted">
						Ainda sem prompt-mestre. Os agentes usam só os trilhos da plataforma.
					</p>
				)}
			</section>

			<Grupo titulo="Links" fontes={links} />
			<Grupo titulo="Documentos" fontes={documentos} />
		</>
	);
}

function Grupo({ titulo, fontes }: { titulo: string; fontes: FonteDoAcervo[] }) {
	return (
		<section className="mt-section max-w-[860px]">
			<h2 className="mb-md mt-0 text-display-sm font-medium">
				{titulo} <span className="text-caption-sm font-normal text-muted">{fontes.length}</span>
			</h2>

			{fontes.length === 0 ? (
				<p className="text-body-sm text-muted">Nada aqui ainda.</p>
			) : (
				<ul className="m-0 flex list-none flex-col gap-sm p-0">
					{fontes.map((f) => (
						<li
							key={f.id}
							className={`rounded-md border bg-surface-card px-lg py-md ${
								f.estado === "quarantined" ? "border-error" : "border-hairline"
							}`}
						>
							<div className="flex items-baseline justify-between gap-md">
								<span className="text-body-sm font-medium text-ink">{f.titulo}</span>
								<span className="text-caption-sm text-muted">{ESTADO[f.estado]}</span>
							</div>

							<p className="mt-xs mb-0 text-caption-sm text-muted">
								{/*
								 * A classe de privacidade é dita, não escondida. "Sensível" que
								 * some da recuperação sem avisar é a pior explicação possível
								 * para "por que o agente não sabe disso?".
								 */}
								{PRIVACIDADE[f.privacidade]}
								{f.estado === "ready" &&
									` · ${f.trechos} ${f.trechos === 1 ? "trecho" : "trechos"}`}
							</p>

							{f.estado === "ready" && f.trechos === 0 && (
								<p className="mt-xs mb-0 text-caption-sm text-error">
									{/* Um PDF de imagem chega aqui parecendo perfeito. */}
									Nada foi extraído deste arquivo. Ele pode ser uma imagem escaneada.
								</p>
							)}

							{f.detalhe && <p className="mt-xs mb-0 text-caption-sm text-error">{f.detalhe}</p>}

							<div className="mt-md">
								<Reindexar sourceId={f.id} desabilitado={f.estado === "indexing"} />
							</div>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
