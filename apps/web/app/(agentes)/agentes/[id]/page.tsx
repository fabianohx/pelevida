import { agenteAberto } from "../../estado";
import { Configuracao } from "./configuracao";

export const metadata = { title: "Configuração · Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O que este agente faz, e a prova disso.
 *
 * A tela **lê** e não cria nada: a linha do agente já existe — foi criada em
 * `/agentes`, ou é a semente da frota. Abrir uma página não é motivo para
 * escrever no banco de ninguém, e quem só tem permissão de leitura precisa
 * conseguir ver o que está configurado.
 */
export default async function ConfiguracaoDoAgente({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	/** Sai da frota que o casco já leu: no mesmo request, não vai ao banco de novo. */
	const agente = await agenteAberto(id);

	return (
		<Configuracao
			id={agente.id}
			nome={agente.nome}
			prompt={agente.prompt}
			exemplos={agente.exemplos}
			regras={agente.regras}
		/>
	);
}
