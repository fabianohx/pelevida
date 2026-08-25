"use server";

import { comClinica } from "@pelevia/app-kit";
import { quandoSai } from "@pelevia/core";
import {
	desfazerEnvio,
	editarMensagem,
	enfileirarMensagem,
	lerRadar,
	resolverCard,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * As três decisões do card: aprovar, editar-e-aprovar, recusar.
 *
 * Todas em linha, todas numa ida ao servidor e numa transação só. Um modal
 * custaria dois cliques por card, e o card tem dez segundos de orçamento.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
	/**
	 * Até quando dá para desfazer, em milissegundos desde a época.
	 *
	 * Vai para a tela porque a contagem é da pessoa, não do servidor: ela precisa
	 * ver quanto tempo ainda tem. Ausente quando não há o que desfazer.
	 */
	desfazerAte?: number;
}

/**
 * "Enviando" não é resposta: a pergunta é **quando**.
 *
 * Aprovar às onze da noite não manda mensagem às onze da noite — o silêncio vai
 * até as oito. Dizer só "enviada" deixa a dona sem saber se furou o horário da
 * cliente, e é a pergunta que ela faz no dia seguinte.
 */
function recado(quando: Date, adiada: boolean, fuso: string): string {
	if (!adiada) return "Sai em 30 segundos.";
	const hora = new Intl.DateTimeFormat("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
		timeZone: fuso,
	}).format(quando);
	return `Fora do horário de contato. Sai amanhã às ${hora}.`;
}

export async function aprovar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	if (!id) return { erro: "Card não informado." };

	const r = await comClinica("radar.act", async (tx, ctx, loc) => {
		const card = (await lerRadar(tx)).find((c) => c.id === id);
		if (!card) return { erro: "Esse card não está mais aberto." };

		if (!(await resolverCard(tx, id, "approved", ctx.userId))) {
			return { erro: "Esse card já foi resolvido." };
		}
		const agora = new Date();
		const partida = quandoSai(agora, loc.timezone);
		if (card.messageId) await enfileirarMensagem(tx, card.messageId, partida.quando);

		return {
			feito: recado(partida.quando, partida.adiada, loc.timezone),
			desfazerAte: partida.quando.getTime(),
		};
	});

	/**
	 * **Sem `revalidatePath` aqui.** Ele recarrega a lista do servidor, o card
	 * aprovado deixa de vir em `lerRadar`, e o componente desmonta — levando
	 * junto o botão de desfazer, que é justamente o que acabou de aparecer.
	 *
	 * Quem mostra o desfecho é o próprio card, que continua montado. A lista
	 * volta ao servidor quando a pessoa navega, ou no `desfazer`, que precisa
	 * dela de volta.
	 */
	return r;
}

/**
 * Devolve o card ao Radar, enquanto a mensagem ainda não saiu.
 *
 * Recusa depois da hora de partida em vez de tentar: um desfazer que chega
 * tarde e diz "pronto" é pior que nenhum, porque a pessoa para de procurar.
 */
export async function desfazer(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	if (!id) return { erro: "Card não informado." };

	const r = await comClinica("radar.act", async (tx) =>
		(await desfazerEnvio(tx, id, new Date()))
			? { feito: "Cancelado. O card voltou para o Radar." }
			: { erro: "Tarde demais: a mensagem já saiu." },
	);

	revalidatePath("/radar");
	return r;
}

export async function editarEAprovar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	const corpo = String(form.get("corpo") ?? "").trim();
	if (!id) return { erro: "Card não informado." };
	if (corpo === "") return { erro: "A mensagem ficou vazia." };

	const r = await comClinica("radar.act", async (tx, ctx, loc) => {
		const card = (await lerRadar(tx)).find((c) => c.id === id);
		if (!card) return { erro: "Esse card não está mais aberto." };
		if (!card.messageId) return { erro: "Esse card não tem mensagem." };

		/**
		 * Edita antes de resolver: se `resolverCard` recusar por corrida, a
		 * transação inteira volta atrás e a edição não fica órfã.
		 */
		await editarMensagem(tx, card.messageId, corpo);
		if (!(await resolverCard(tx, id, "edited", ctx.userId))) {
			return { erro: "Esse card já foi resolvido." };
		}
		const partida = quandoSai(new Date(), loc.timezone);
		await enfileirarMensagem(tx, card.messageId, partida.quando);

		return {
			feito: recado(partida.quando, partida.adiada, loc.timezone),
			desfazerAte: partida.quando.getTime(),
		};
	});

	/** Mesmo motivo do `aprovar`: recarregar desmonta o card e some o desfazer. */
	return r;
}

export async function recusar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("opportunityId") ?? "");
	const motivo = String(form.get("motivo") ?? "").trim();
	if (!id) return { erro: "Card não informado." };
	/**
	 * O motivo é obrigatório. Recusa sem motivo é um número; com motivo é uma
	 * correção — e é o único jeito de o motor parar de sugerir o mesmo erro.
	 */
	if (motivo.length < 3) return { erro: "Diga por que não é uma boa hora." };

	const r = await comClinica("radar.act", async (tx, ctx) => {
		const resolvido = await resolverCard(tx, id, "rejected", ctx.userId, motivo);
		return resolvido ? { feito: "Recusado." } : { erro: "Esse card já foi resolvido." };
	});

	revalidatePath("/radar");
	return r;
}
