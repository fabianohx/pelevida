import { comClinica } from "@pelevia/app-kit";
import { lerRegras } from "@pelevia/tenancy";
import { agenteAberto } from "../../../estado";
import { Painel } from "./painel";

export const metadata = { title: "Regras · Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O que fazer e o que não fazer.
 *
 * Vive ao lado do prompt livre, não no lugar dele. O prompt diz o que este
 * agente **é**; a lista diz o que ele sempre faz e o que ele nunca faz — e cada
 * linha liga e desliga sozinha, que é o que permite descobrir qual delas
 * produziu determinada resposta.
 *
 * O mesmo painel aparece no Ensaio, à direita da conversa. É lá que ele é
 * usado de verdade; aqui é onde se lê a lista inteira de uma vez.
 */
export default async function Regras({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const agente = await agenteAberto(id);
	const regras = await comClinica("agents.read", (tx) => lerRegras(tx, agente.id));

	return (
		<div className="flex flex-col gap-lg">
			<p className="m-0 max-w-[620px] text-caption-sm text-muted">
				Elas entram em toda mensagem deste agente, antes do jeito de falar e antes do que ele
				recupera do acervo. Uma regra é uma frase; o que não cabe numa frase é a Configuração.
			</p>

			<div className="flex max-w-[620px] flex-col rounded-md border border-hairline bg-surface-card p-lg">
				<Painel agentId={agente.id} regras={regras} />
			</div>
		</div>
	);
}
