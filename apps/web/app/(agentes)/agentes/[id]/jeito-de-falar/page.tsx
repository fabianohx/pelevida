import { comClinica } from "@pelevia/app-kit";
import { lerExemplos } from "@pelevia/tenancy";
import { agenteAberto } from "../../../estado";
import { lerAutores } from "./actions";
import { Importar } from "./importar";
import { type ExemploNaLista, Guia, Lista } from "./lista";

export const metadata = { title: "Jeito de falar · Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * De onde este agente tira o jeito de falar.
 *
 * A tela existe porque descrição de tom não é tom. "Sou cordial e objetiva"
 * produz um robô cordial e objetivo, que não é a atendente de ninguém. O que
 * carrega o jeito de falar é o par pergunta/resposta de uma conversa que
 * aconteceu — e sobretudo os pares em que ela **diz não**, que é o que nenhum
 * prompt consegue descrever.
 */
export default async function JeitoDeFalar({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const agente = await agenteAberto(id);
	const exemplos = await comClinica("corpus.read", (tx) => lerExemplos(tx, agente.id));

	const naLista: ExemploNaLista[] = exemplos.map((e) => ({
		id: e.id,
		pergunta: e.pergunta,
		resposta: e.resposta,
		classe: e.classe,
		aprovado: e.aprovado,
		fixado: e.fixado,
		indexado: e.indexado,
	}));

	const usados = naLista.filter((e) => e.aprovado).length;
	const fixos = naLista.filter((e) => e.fixado).length;

	return (
		<>
			<p className="max-w-[640px] text-caption-sm text-muted">
				Ele aprende a falar como a clínica fala lendo conversas de verdade. Nomes, telefones e
				e-mails são trocados por marcadores antes de qualquer coisa ser guardada, e assunto sensível
				é descartado — não guardado.
			</p>

			<div className="mt-lg flex max-w-[880px] flex-col gap-lg">
				<Importar agentId={agente.id} lerAutores={lerAutores} />

				<Guia agentId={agente.id} guia={agente.guiaDeEstilo} />

				<section className="flex flex-col gap-md">
					<div className="flex items-baseline justify-between gap-md">
						<h2 className="m-0 text-display-sm font-medium">Exemplos</h2>
						<span className="text-caption-sm text-muted">
							{usados} em uso · {fixos} sempre junto
						</span>
					</div>
					<Lista agentId={agente.id} exemplos={naLista} />
				</section>
			</div>
		</>
	);
}
