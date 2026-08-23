import type { SocketDoQr } from "@pelevia/adapters";

/**
 * A conexão com o WhatsApp, por QR.
 *
 * **Ainda não implementada**, e de propósito: a biblioteca (Baileys) é a única
 * dependência não oficial do sistema, e ela entra quando houver uma clínica
 * pedindo o canal barato — não antes. Instalar agora seria carregar uma
 * dependência que muda sem aviso durante meses de desenvolvimento.
 *
 * O que já existe é o formato: o adaptador em `packages/adapters/whatsapp-qr`
 * está inteiro e testado contra este contrato, e o processo em volta também.
 * Quando a biblioteca entrar, entra **aqui**, num arquivo de trinta linhas.
 *
 * O contrato é estreito por segurança: três métodos, nenhum deles com acesso ao
 * banco. O que vier da biblioteca não alcança dado de clínica sem passar pelo
 * adaptador.
 */

export interface OpcoesDoSocket {
	numero: string;
}

export async function abrirSocket(_o: OpcoesDoSocket): Promise<SocketDoQr> {
	throw new Error(
		"O socket do WhatsApp por QR ainda não está implementado. " +
			"Use o canal oficial da Meta, ou implemente tools/qr-worker/src/socket.ts.",
	);
}
