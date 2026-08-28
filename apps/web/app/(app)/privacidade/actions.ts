"use server";

import { comClinica } from "@pelevia/app-kit";
import {
	decidirExclusao,
	protocoloDePedido,
	type SituacaoDaCliente,
	valoresAnonimizados,
} from "@pelevia/core";
import { apagarConversasDaCliente } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";

/**
 * Os quatro direitos da LGPD, como operação de sistema.
 *
 * Cada um registra um pedido com protocolo, faz o que tem que fazer e escreve
 * o resultado em português para a clínica ler. Nenhum deles depende de alguém
 * lembrar de rodar um SQL.
 */

export type TipoPedido = "access" | "correction" | "deletion" | "portability";

export interface Resultado {
	protocolo: string;
	mensagem: string;
}

/**
 * O retrato completo de uma pessoa no sistema.
 *
 * Serve para acesso e para portabilidade — a diferença entre os dois é o que a
 * clínica faz com o arquivo, não o que ele contém.
 */
async function retrato(tx: import("@pelevia/tenancy").TenantTx, clientId: string) {
	const cliente = await tx
		.selectFrom("clients")
		.selectAll()
		.where("id", "=", clientId)
		.executeTakeFirst();

	const auditoria = await tx
		.selectFrom("audit_log")
		.select(["at", "action", "entity", "detail"])
		.where("entity", "=", "clients")
		.where("entity_id", "=", clientId)
		.orderBy("at")
		.execute();

	return { cliente, auditoria, geradoEm: new Date().toISOString() };
}

async function registrar(
	tx: import("@pelevia/tenancy").TenantTx,
	dados: {
		clientId: string | null;
		protocol: string;
		kind: TipoPedido;
		outcome: string;
		payload?: unknown;
	},
): Promise<void> {
	await tx
		.insertInto("data_subject_requests")
		.values({
			client_id: dados.clientId,
			protocol: dados.protocol,
			kind: dados.kind,
			status: "done",
			completed_at: new Date(),
			outcome: dados.outcome,
			payload: dados.payload ? JSON.stringify(dados.payload) : null,
		})
		.execute();
}

export async function pedidoDeAcesso(
	clientId: string,
	kind: TipoPedido = "access",
): Promise<Resultado> {
	const agora = new Date();
	const protocolo = protocoloDePedido(agora, crypto.randomUUID().replace(/-/g, ""));

	return comClinica("lgpd.handleRequest", async (tx) => {
		const dados = await retrato(tx, clientId);
		const mensagem =
			kind === "portability"
				? "Pacote gerado em formato aberto, pronto para entregar à titular ou a outra clínica."
				: "Cópia dos dados gerada e registrada com protocolo.";

		await registrar(tx, { clientId, protocol: protocolo, kind, outcome: mensagem, payload: dados });
		revalidatePath("/privacidade");
		return { protocolo, mensagem };
	});
}

export async function pedidoDePortabilidade(clientId: string): Promise<Resultado> {
	return pedidoDeAcesso(clientId, "portability");
}

export async function pedidoDeCorrecao(
	clientId: string,
	campos: { name?: string; phone_e164?: string | null },
): Promise<Resultado> {
	const agora = new Date();
	const protocolo = protocoloDePedido(agora, crypto.randomUUID().replace(/-/g, ""));

	return comClinica("lgpd.handleRequest", async (tx) => {
		await tx.updateTable("clients").set(campos).where("id", "=", clientId).execute();
		const mensagem = `Dados corrigidos: ${Object.keys(campos).join(", ")}.`;
		await registrar(tx, { clientId, protocol: protocolo, kind: "correction", outcome: mensagem });
		revalidatePath("/privacidade");
		return { protocolo, mensagem };
	});
}

/**
 * Exclusão, que é o único dos quatro que precisa decidir.
 *
 * A regra mora em `@pelevia/core`: se existe prontuário dentro da guarda de 20
 * anos, anonimiza o identificador e mantém o conteúdo clínico; senão, apaga.
 * A clínica é informada de qual dos dois aconteceu, com o motivo.
 */
export async function pedidoDeExclusao(clientId: string): Promise<Resultado> {
	const agora = new Date();
	const protocolo = protocoloDePedido(agora, crypto.randomUUID().replace(/-/g, ""));

	return comClinica("lgpd.handleRequest", async (tx) => {
		const situacao: SituacaoDaCliente = await situacaoDe(tx, clientId);
		const decisao = decidirExclusao(situacao, agora);

		if (decisao.acao === "apagar") {
			// O pedido é gravado antes, senão a `on delete set null` apaga o
			// vínculo e o registro do pedido some junto com a cliente.
			await registrar(tx, {
				clientId,
				protocol: protocolo,
				kind: "deletion",
				outcome: decisao.explicacao,
			});
			await tx.deleteFrom("clients").where("id", "=", clientId).execute();
		} else {
			/**
			 * A conversa vai embora **também** no caminho de anonimização.
			 *
			 * Conversa não é prontuário: não está sob a guarda de 20 anos do CFM,
			 * e o que ela guarda é a pessoa falando de si com as próprias
			 * palavras. Anonimizar a ficha e deixar isso no banco é fingir que
			 * apagou. No caminho de apagar a ficha inteira, quem cobre é o
			 * `on delete cascade`.
			 */
			await apagarConversasDaCliente(tx, clientId);

			await tx
				.updateTable("clients")
				.set({
					...valoresAnonimizados(protocolo),
					anonymized_at: agora,
					anonymization_protocol: protocolo,
				})
				.where("id", "=", clientId)
				.execute();
			await registrar(tx, {
				clientId,
				protocol: protocolo,
				kind: "deletion",
				outcome: decisao.explicacao,
			});
		}

		revalidatePath("/privacidade");
		revalidatePath("/cadastros/clientes");
		return { protocolo, mensagem: decisao.explicacao };
	});
}

/**
 * Se existe prontuário e quando foi o último atendimento.
 *
 * As tabelas clínicas chegam na Task 16; até lá a resposta é "não há
 * prontuário", o que é verdade e não é chute. Quando elas existirem, só esta
 * função muda — a regra de decisão já está escrita e testada.
 */
async function situacaoDe(
	_tx: import("@pelevia/tenancy").TenantTx,
	_clientId: string,
): Promise<SituacaoDaCliente> {
	return { temRegistroClinico: false, ultimoAtendimentoEm: null };
}
