import { type Action, assertCan, type Role } from "@pelevia/core";
import { contextoDaClinica, type TenantTx, withTenant } from "@pelevia/tenancy";
import { redirect } from "next/navigation";
import { lerSessao } from "./session";

/**
 * O portão de toda página e todo handler.
 *
 * Existe para que "resolver a clínica e embrulhar em `withTenant`" seja o
 * caminho mais curto, e não uma disciplina que alguém lembra. Caminho curto que
 * é o certo é a única forma de regra que sobrevive a pressa.
 */

export interface Contexto {
	userId: string;
	tenantId: string;
	role: Role;
	/** Quem entrou e onde, para o trilho. Sai da mesma linha que o papel. */
	usuario: string;
	clinica: string;
	cidade: string | null;
	uf: string | null;
}

/** Sessão válida, ou vai para o login. */
export async function exigirSessao(): Promise<{ userId: string; tenantId: string | null }> {
	const s = await lerSessao();
	if (!s) redirect("/login");
	return { userId: s.userId, tenantId: s.tenantId };
}

/** Sessão com clínica escolhida e papel resolvido. */
export async function exigirClinica(): Promise<Contexto> {
	const s = await exigirSessao();
	if (!s.tenantId) redirect("/clinicas");

	const c = await contextoDaClinica(s.userId, s.tenantId);
	// Acesso removido, ou clínica suspensa, com sessão ainda aberta: volta para
	// a escolha em vez de mostrar uma tela vazia.
	if (!c) redirect("/clinicas");

	return { userId: s.userId, tenantId: s.tenantId, ...c };
}

/**
 * O único caminho até o dado de uma clínica dentro do app.
 *
 * Confere a permissão **antes** de abrir a transação: negar depois de já ter
 * lido é tarde, e negar depois de já ter escrito é pior.
 */
export async function comClinica<T>(
	action: Action,
	fn: (tx: TenantTx, ctx: Contexto) => Promise<T>,
): Promise<T> {
	const ctx = await exigirClinica();
	assertCan(ctx.role, action);
	return withTenant(ctx.tenantId, (tx) => fn(tx, ctx));
}
