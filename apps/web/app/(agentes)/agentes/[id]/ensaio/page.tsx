import { comClinica } from "@pelevia/app-kit";
import {
	clientesParaEnsaio,
	lerConversa,
	lerMensagens,
	lerRegras,
	ultimoEnsaio,
} from "@pelevia/tenancy";
import Link from "next/link";
import { agenteAberto } from "../../../estado";
import { Painel } from "../regras/painel";
import { type BolhaInicial, Conversa } from "./conversa";

export const metadata = { title: "Ensaio · Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O ensaio: a dona conversa fingindo ser cliente.
 *
 * Volta de onde parou, e **só do ensaio deste agente**: `ultimoEnsaio` filtra
 * por `origin` e por `agent_id`. Sem o segundo filtro, entrar aqui abriria a
 * conversa do agente vizinho — com o nome certo no topo e o histórico errado
 * embaixo, que é o defeito que ninguém reporta porque ninguém percebe.
 */
export default async function Ensaio({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const agente = await agenteAberto(id);

	const dados = await comClinica("agents.read", async (tx) => {
		const ensaio = await ultimoEnsaio(tx, agente.id);
		const conversa = ensaio ? await lerConversa(tx, ensaio) : null;
		const mensagens = ensaio ? await lerMensagens(tx, ensaio) : [];

		return {
			clientes: await clientesParaEnsaio(tx),
			conversaId: ensaio,
			clienteAtual: conversa?.clientId ?? null,
			encerrada: conversa?.encerradaEm != null,
			inicial: mensagens.map((m): BolhaInicial => ({ quem: m.quem, texto: m.texto })),
			regras: await lerRegras(tx, agente.id),
		};
	});

	return (
		<>
			{/*
			 * Sem acervo ele sabe falar e não sabe mais nada — nem horário, nem
			 * endereço, nem o que a clínica faz. Ensaiar contra uma base vazia
			 * ensina o tom e leva a dona a corrigir o prompt por um defeito que não
			 * está no prompt.
			 */}
			{agente.acervo === 0 && (
				<p className="mb-md rounded-md border border-dashed border-hairline p-md text-caption-sm text-muted">
					Este agente não tem nada para ler. Ele vai saber falar, mas não vai saber horário,
					endereço nem o que a clínica faz —{" "}
					<Link href="/base" className="text-legal-link">
						preencher a Base de IA
					</Link>{" "}
					ou{" "}
					<Link href={`/agentes/${agente.id}/conhecimento`} className="text-legal-link">
						dar material só a ele
					</Link>
					.
				</p>
			)}

			{!agente.ligado && (
				<p className="mb-md text-caption-sm text-muted">
					Ele está desligado. O ensaio funciona mesmo assim — desligado quer dizer que nada sai no
					WhatsApp, não que ele pare de pensar.
				</p>
			)}

			<Conversa
				agentId={agente.id}
				conversaId={dados.conversaId}
				inicial={dados.inicial}
				clientes={dados.clientes}
				clienteAtual={dados.clienteAtual}
				encerrada={dados.encerrada}
				painel={<Painel agentId={agente.id} regras={dados.regras} />}
			/>
		</>
	);
}
