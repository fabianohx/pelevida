"use server";

import { comClinica } from "@pelevia/app-kit";
import { diaPedido, entender, nomeNaFrase } from "@pelevia/core";
import {
	agendaDeHoje,
	aplicarRemarcacao,
	gastoDaCliente,
	type PropostaDeRemarcacao,
	proporRemarcacao,
	receitaDoMesCorrente,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * O atalho, do lado do servidor.
 *
 * `entender` decide o que a frase pede, e ele é uma lista fechada em código.
 * Aqui não há `else` que "tenta fazer alguma coisa": o que não está na lista
 * chega como `nao_entendi` e vira uma resposta com exemplos.
 *
 * A remarcação é a **única** escrita, e ela mora numa segunda ação: `perguntar`
 * nunca escreve, e não tem parâmetro que a faça escrever.
 */

export interface Resposta {
	texto: string;
	conta?: string | null;
	ondeFazer?: string;
	sugestoes?: string[];
	proposta?: {
		appointmentId: string;
		deISO: string;
		paraISO: string;
		frase: string;
	};
}

export async function perguntar(_anterior: Resposta | null, form: FormData): Promise<Resposta> {
	const texto = String(form.get("pergunta") ?? "");
	const agora = new Date();
	const e = entender(texto);

	if (e.tipo === "recusado") {
		return { texto: e.motivo, ondeFazer: e.ondeFazer };
	}
	if (e.tipo === "nao_entendi") {
		return { texto: "Não entendi. Sei responder estas:", sugestoes: e.sugestoes };
	}

	if (e.tipo === "pergunta") {
		if (e.intencao.id === "receita_do_mes") {
			return comClinica("finance.read", (tx) => receitaDoMesCorrente(tx, agora));
		}
		if (e.intencao.id === "agenda_do_dia") {
			return comClinica("agenda.read", (tx) => agendaDeHoje(tx, agora));
		}
		const nome = nomeNaFrase(texto);
		if (!nome) return { texto: "De quem? Diga o nome da cliente." };
		return comClinica("finance.read", (tx) => gastoDaCliente(tx, nome));
	}

	/**
	 * Proposta. Monta o que **seria** feito e devolve para a tela — sem escrever
	 * nada. Quem escreve é `confirmarRemarcacao`, depois do segundo clique.
	 */
	const nome = nomeNaFrase(texto);
	const dia = diaPedido(texto, agora);
	if (!nome) return { texto: "Quem eu remarco? Diga o nome da cliente." };
	if (!dia) return { texto: "Para que dia? Diga o dia da semana." };

	const r = await comClinica("agenda.write", (tx) => proporRemarcacao(tx, { nome, dia, agora }));
	if (!r.ok) return { texto: r.motivo };

	return {
		texto: r.proposta.frase,
		proposta: propostaParaTela(r.proposta),
	};
}

function propostaParaTela(p: PropostaDeRemarcacao): NonNullable<Resposta["proposta"]> {
	return {
		appointmentId: p.appointmentId,
		deISO: p.de.toISOString(),
		paraISO: p.para.toISOString(),
		frase: p.frase,
	};
}

/**
 * A escrita, depois do sim.
 *
 * Recebe o `de` que a proposta mostrou. Se o horário mudou entre a proposta e o
 * clique, a remarcação é recusada — duas pessoas mexendo na agenda ao mesmo
 * tempo fariam a segunda mover um horário que já não é o que ela viu.
 */
export async function confirmarRemarcacao(
	_anterior: Resposta | null,
	form: FormData,
): Promise<Resposta> {
	const appointmentId = String(form.get("appointmentId") ?? "");
	const deISO = String(form.get("deISO") ?? "");
	const paraISO = String(form.get("paraISO") ?? "");
	if (!appointmentId || !deISO || !paraISO) return { texto: "Proposta incompleta." };

	const r = await comClinica("agenda.write", (tx) =>
		aplicarRemarcacao(tx, {
			appointmentId,
			deEsperado: new Date(deISO),
			para: new Date(paraISO),
		}),
	);

	revalidatePath("/agenda");
	return r.ok ? { texto: "Remarcado." } : { texto: r.motivo };
}
