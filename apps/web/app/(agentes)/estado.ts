import { comClinica } from "@pelevia/app-kit";
import { actionsOf } from "@pelevia/core";
import { type AgenteNaFrota, canalConectado, lerFrota } from "@pelevia/tenancy";
import { notFound } from "next/navigation";
import { cache } from "react";

/**
 * O estado do módulo, lido **uma vez por navegação**.
 *
 * O casco e a página são dois componentes de servidor no mesmo render, e cada
 * um abria a própria transação: entrar em Configuração lia a linha do agente
 * duas vezes e rodava as contagens duas vezes. `cache` do React desduplica
 * dentro do request — a segunda chamada devolve o que a primeira já trouxe, sem
 * tocar no banco.
 *
 * **O portão continua sendo o `comClinica` daqui.** Ele exige `agents.read`,
 * que é o que o casco já exige de quem entra no módulo; quem precisa de mais —
 * a tabela de canais, sob `clinic.settings` — abre a sua própria transação e
 * não usa este atalho para escapar da permissão dela.
 *
 * É por isso que o canal entra por `canalConectado`, e não por `lerCanais`: o
 * trilho escreve uma palavra, e `lerCanais` traz telefone, contador do dia e
 * aceite de risco de todos os canais para produzi-la. Um dado que não é lido
 * não deveria atravessar uma transação de `agents.read` — e essa é a mesma
 * lição que a contagem de exemplos já tinha aprendido.
 *
 * As duas consultas ficam em série de propósito: uma transação é uma conexão, e
 * `Promise.all` aqui não paralelizaria nada.
 */
export const estadoDaOficina = cache(async () =>
	comClinica("agents.read", async (tx, ctx) => ({
		podem: new Set(actionsOf(ctx.role)),
		clinica: ctx.clinica,
		/** Já vem com as contagens de cada agente: exemplos, acervo e regras. */
		frota: await lerFrota(tx),
		conectado: (await canalConectado(tx)) !== null,
	})),
);

/**
 * O agente da rota, ou 404.
 *
 * Sai da frota que o casco já leu, e não de uma consulta nova: eram duas
 * leituras da mesma linha em toda navegação dentro do módulo. Id que não é de
 * ninguém — link velho, agente apagado noutra aba — é `notFound`, e não um
 * `null` que cada tela teria de tratar do seu jeito.
 */
export async function agenteAberto(id: string): Promise<AgenteNaFrota> {
	const { frota } = await estadoDaOficina();
	const agente = frota.find((a) => a.id === id);
	if (!agente) notFound();
	return agente;
}
