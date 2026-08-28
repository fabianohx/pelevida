import { comClinica } from "@pelevia/app-kit";
import { ESTADOS_EM_ANDAMENTO } from "@pelevia/core";
import {
	type ClasseDePrivacidade,
	type EstadoDaFonte,
	type FonteDoAcervo,
	lerAcervo,
} from "@pelevia/tenancy";
import type { ReactNode } from "react";
import {
	AdicionarFaq,
	AdicionarLink,
	EnviarDocumento,
	PromptMestre,
	Reindexar,
} from "./formulario";

export const metadata = { title: "Base de IA · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O acervo global: prompt-mestre, links e documentos.
 *
 * Cada fonte mostra **o estado e a classe de privacidade**. Uma fonte sensível
 * diz que é sensível, em vez de simplesmente não aparecer na recuperação — o
 * silêncio é a pior explicação possível para "por que o agente não sabe disso?".
 */

/**
 * O rótulo de cada estado, no vocabulário do banco.
 *
 * Dizia `indexing` e `ready`, que não existem no enum. `Record` sobre uma união
 * errada não protege nada: parece exaustivo e deixa toda fonte de fato indexada
 * sem rótulo. Agora a união vem do core e o banco é conferido contra ela.
 */
const ESTADO: Record<EstadoDaFonte, string> = {
	pending: "Na fila",
	fetching: "Lendo",
	classified: "Classificando",
	indexed: "Pronta",
	quarantined: "Em quarentena",
	failed: "Falhou",
};

const PRIVACIDADE: Record<ClasseDePrivacidade, string> = {
	public: "Pode ser usada nas mensagens",
	sensitive: "Sensível — nunca vai para o modelo",
	unclassified: "Ainda não classificada",
};

/**
 * Enquanto está nestes, a releitura não pode ser disparada de novo.
 *
 * A lista vem do core, a mesma que `marcarParaReindexar` usa no `where`. Duas
 * cópias divergem, e a divergência aqui é botão clicável para uma fonte que o
 * repositório vai recusar.
 */
const SEM_PROMPT = "Ainda sem prompt-mestre. Os agentes usam só os trilhos da plataforma.";

/**
 * O que dizer sobre o prompt mais recente.
 *
 * Nunca "em uso" por padrão: um prompt em quarentena não vale para agente
 * nenhum, e chamá-lo de em uso seria a tela mentindo sobre a única coisa que
 * ela existe para responder.
 */
function textoDoPrompt(p: FonteDoAcervo): string {
	const dia = p.criadaEm.toLocaleDateString("pt-BR");
	if (p.estado === "indexed") return `Em uso desde ${dia}. Substituir cria uma versão nova.`;
	if (p.estado === "quarantined") {
		return `Salvo em ${dia} e barrado na classificação. Nenhum agente está usando este texto.`;
	}
	if (p.estado === "failed") return `Salvo em ${dia}, mas a leitura falhou. Nenhum agente o usa.`;
	return `Salvo em ${dia}. Ainda sendo lido — passa a valer quando terminar.`;
}

const EM_ANDAMENTO: ReadonlySet<EstadoDaFonte> = new Set(ESTADOS_EM_ANDAMENTO);

export default async function Base() {
	const fontes = await comClinica("corpus.read", (tx) => lerAcervo(tx, null));

	const prompt = fontes.find((f) => f.especie === "prompt");
	const perguntas = fontes.filter((f) => f.especie === "faq");
	const links = fontes.filter((f) => f.especie === "link");
	const documentos = fontes.filter((f) => f.especie === "document");
	const emQuarentena = fontes.filter((f) => f.estado === "quarantined");

	return (
		<>
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Base de IA</h1>
			<p className="mt-xs max-w-[620px] text-caption-sm text-muted">
				O que todo agente da clínica sabe. O prompt-mestre define o tom; perguntas frequentes, links
				e documentos entram como referência.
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
				<h2 className="mb-xs mt-0 text-display-sm font-medium">Prompt-mestre</h2>
				{/*
				 * O rótulo diz o estado do prompt mais recente, e não "em uso" por
				 * padrão. Um prompt em quarentena não está valendo para agente
				 * nenhum, e chamá-lo de "em uso" seria a tela mentindo sobre a
				 * única coisa que ela existe para responder.
				 */}
				<p className="mb-md mt-0 text-caption-sm text-muted">
					{prompt ? textoDoPrompt(prompt) : SEM_PROMPT}
				</p>
				<PromptMestre atual={prompt?.corpo ?? null} />
			</section>

			{/*
			 * As perguntas vêm antes de links e documentos porque é o que responde
			 * a maior parte do que uma cliente escreve — e porque é o único grupo
			 * que a dona preenche sem sair da tela nem procurar um arquivo.
			 */}
			<Grupo titulo="Perguntas frequentes" fontes={perguntas}>
				<AdicionarFaq />
			</Grupo>
			<Grupo titulo="Links" fontes={links}>
				<AdicionarLink />
			</Grupo>
			<Grupo titulo="Documentos" fontes={documentos}>
				<EnviarDocumento />
			</Grupo>
		</>
	);
}

function Grupo({
	titulo,
	fontes,
	children,
}: {
	titulo: string;
	fontes: FonteDoAcervo[];
	children?: ReactNode;
}) {
	return (
		<section className="mt-section max-w-[860px]">
			<h2 className="mb-md mt-0 text-display-sm font-medium">
				{titulo} <span className="text-caption-sm font-normal text-muted">{fontes.length}</span>
			</h2>

			{children ? <div className="mb-lg">{children}</div> : null}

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
								{f.estado === "indexed" &&
									` · ${f.trechos} ${f.trechos === 1 ? "trecho" : "trechos"}`}
							</p>

							{f.estado === "indexed" && f.trechos === 0 && (
								<p className="mt-xs mb-0 text-caption-sm text-error">
									{/* Um PDF de imagem chega aqui parecendo perfeito. */}
									Nada foi extraído deste arquivo. Ele pode ser uma imagem escaneada.
								</p>
							)}

							{f.detalhe && <p className="mt-xs mb-0 text-caption-sm text-error">{f.detalhe}</p>}

							<div className="mt-md">
								<Reindexar sourceId={f.id} desabilitado={EM_ANDAMENTO.has(f.estado)} />
							</div>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
