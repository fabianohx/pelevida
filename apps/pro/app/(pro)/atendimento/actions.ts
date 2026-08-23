"use server";

import { randomUUID } from "node:crypto";
import {
	chaveDaFoto,
	concluir,
	conferirFoto,
	escolherPacote,
	type MomentoDaFoto,
	marcarFalta,
	modeloParaCategoria,
	prepararRegistro,
} from "@pelevia/core";
import {
	anexar,
	consumirSessao,
	gravarAtendimento,
	gravarRegistro,
	lerAtendimentoDoAgendamento,
	lerParaConcluir,
	lerSaldos,
	marcarComoFalta,
	type TenantTx,
} from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { arquivos } from "../../../lib/arquivos";
import { comoProfissional } from "../../../lib/pro";

/**
 * O que o app da profissional escreve. Três coisas, e nada além.
 *
 * Cada ação resolve a clínica **e a profissional** antes de tocar em qualquer
 * linha: `comoProfissional` filtra por `professional_id` na leitura, então um
 * id de agendamento adivinhado no formulário não alcança a agenda de uma
 * colega — a consulta simplesmente não o encontra.
 */

export interface Resposta {
	erro?: string;
	feito?: string;
}

export async function marcarFeito(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("appointmentId") ?? "");
	if (!id) return { erro: "Atendimento não informado." };

	return comoProfissional(async (tx, ctx) => {
		const ag = await lerParaConcluir(tx, id, ctx.professionalId);
		if (!ag) return { erro: "Esse atendimento não está na sua agenda." };

		const decisao = concluir(ag, new Date());
		if (!decisao.ok) return { erro: decisao.mensagem };
		if ("jaEstava" in decisao) return { feito: "Já estava registrado." };

		const at = await gravarAtendimento(tx, decisao.atendimento);
		const sessao = await gastarSessao(tx, ag.clientId, ag.serviceId, at.id);

		revalidatePath("/hoje");
		revalidatePath(`/atendimento/${id}`);
		return { feito: sessao ? `Atendimento registrado. ${sessao}` : "Atendimento registrado." };
	});
}

/**
 * Gasta uma sessão de pacote, se houver.
 *
 * Chamado **só daqui**, depois de o atendimento existir — a assinatura de
 * `consumirSessao` exige o `attendanceId`, então a marcação não tem como
 * chamar. Devolve a frase para a tela; sem pacote, devolve nulo e o
 * atendimento segue normal.
 */
async function gastarSessao(
	tx: TenantTx,
	clientId: string,
	serviceId: string,
	attendanceId: string,
): Promise<string | null> {
	const escolha = escolherPacote(await lerSaldos(tx, clientId), serviceId, new Date());
	if (!escolha.usa) return null;

	const r = await consumirSessao(tx, escolha.pacote.id, attendanceId);
	if (!r.consumiu) return null;

	const restam = escolha.pacote.sessionsLeft - 1;
	return `Sobraram ${restam} ${restam === 1 ? "sessão" : "sessões"} no pacote.`;
}

export async function registrarFalta(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("appointmentId") ?? "");
	if (!id) return { erro: "Atendimento não informado." };

	return comoProfissional(async (tx, ctx) => {
		const ag = await lerParaConcluir(tx, id, ctx.professionalId);
		if (!ag) return { erro: "Esse atendimento não está na sua agenda." };

		const decisao = marcarFalta(ag, new Date());
		if (!decisao.ok) return { erro: decisao.mensagem };

		await marcarComoFalta(tx, id);
		revalidatePath("/hoje");
		revalidatePath(`/atendimento/${id}`);
		return { feito: "Falta registrada." };
	});
}

/**
 * A anotação clínica, com as fotos.
 *
 * Escreve o registro e os anexos na **mesma transação**, mas grava o arquivo
 * no disco **antes** dela: gravar arquivo de dentro de uma transação faz um
 * rollback deixar objeto órfão, e órfão em armazenamento é o lixo que ninguém
 * limpa. Se a transação cair depois, sobra um arquivo sem linha — inofensivo e
 * varrível — em vez de uma linha apontando para nada.
 */
export async function salvarProntuario(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("appointmentId") ?? "");
	if (!id) return { erro: "Atendimento não informado." };

	const campos: Record<string, unknown> = {};
	for (const [chave, valor] of form.entries()) {
		if (chave.startsWith("campo.") && typeof valor === "string") {
			campos[chave.slice("campo.".length)] = valor;
		}
	}

	const recebidas: Array<{ momento: MomentoDaFoto; arquivo: File }> = [];
	for (const momento of ["antes", "depois"] as const) {
		for (const v of form.getAll(`foto.${momento}`)) {
			if (v instanceof File && v.size > 0) recebidas.push({ momento, arquivo: v });
		}
	}

	for (const { arquivo } of recebidas) {
		const c = conferirFoto({ nome: arquivo.name, mime: arquivo.type, bytes: arquivo.size });
		if (!c.ok) return { erro: c.mensagem };
	}

	return comoProfissional(async (tx, ctx) => {
		const ag = await lerParaConcluir(tx, id, ctx.professionalId);
		if (!ag) return { erro: "Esse atendimento não está na sua agenda." };

		/**
		 * Concluir vem junto: escrever o prontuário é a prova mais forte de que
		 * o atendimento aconteceu, e pedir dois toques para o mesmo fato é como
		 * se acumula uma lista de "falta marcar feito" no fim do dia.
		 */
		const decisao = concluir(ag, new Date());
		if (!decisao.ok) return { erro: decisao.mensagem };
		const atendimentoId =
			"jaEstava" in decisao
				? await lerAtendimentoDoAgendamento(tx, id)
				: (await gravarAtendimento(tx, decisao.atendimento)).id;

		if (!atendimentoId) return { erro: "Não consegui localizar o atendimento." };

		/**
		 * Também gasta a sessão aqui, e é idempotente: a unicidade em
		 * `attendance_id` faz a segunda chamada não consumir nada. Salvar a
		 * anotação depois de já ter marcado feito não pode cobrar duas sessões.
		 */
		await gastarSessao(tx, ag.clientId, ag.serviceId, atendimentoId);

		const modelo = modeloParaCategoria(String(form.get("categoria") ?? "") || null);
		const preparado = prepararRegistro({
			clientId: ag.clientId,
			attendanceId: atendimentoId,
			authorId: ctx.professionalId,
			template: modelo,
			campos,
		});
		if (!preparado.ok) {
			const falta = preparado.rejeicoes.map((r) => r.rotulo).join(", ");
			return { erro: `Preencha: ${falta}.` };
		}

		const recordId = await gravarRegistro(tx, preparado.registro);

		for (const { momento, arquivo } of recebidas) {
			const conteudo = new Uint8Array(await arquivo.arrayBuffer());
			const chave = chaveDaFoto(ctx.tenantId, recordId, momento, randomUUID(), arquivo.type);
			const gravado = await arquivos().gravar(chave, conteudo, arquivo.type);
			await anexar(tx, {
				recordId,
				objectKey: gravado.chave,
				mime: arquivo.type,
				bytes: gravado.bytes,
				contentHash: gravado.hash,
				kind: momento,
			});
		}

		revalidatePath("/hoje");
		revalidatePath(`/atendimento/${id}`);
		return { feito: "Anotação salva." };
	});
}
