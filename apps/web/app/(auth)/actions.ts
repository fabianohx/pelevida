"use server";

import { abrirSessao, fecharSessao, lerSessao, trocarClinica } from "@pelevia/app-kit";
import { fakeVerify, verifyPassword } from "@pelevia/core";
import { findAccountByEmail, tenantsForUser } from "@pelevia/tenancy";
import { redirect } from "next/navigation";

export interface EstadoLogin {
	erro?: string;
}

/**
 * A resposta é a mesma para e-mail inexistente e senha errada — e o tempo
 * também, por causa do `fakeVerify`. Mensagem específica ("este e-mail não
 * existe") é cortesia para quem está enumerando a base.
 */
const MESMA_RESPOSTA = "E-mail ou senha incorretos.";

export async function entrar(_estado: EstadoLogin, form: FormData): Promise<EstadoLogin> {
	const email = String(form.get("email") ?? "").trim();
	const senha = String(form.get("senha") ?? "");
	if (!email || !senha) return { erro: MESMA_RESPOSTA };

	const conta = await findAccountByEmail(email);
	const ok = conta?.passwordHash
		? await verifyPassword(senha, conta.passwordHash)
		: await fakeVerify();

	if (!ok || !conta) return { erro: MESMA_RESPOSTA };

	const clinicas = (await tenantsForUser(conta.id)).filter(
		(c: { status: string }) => c.status === "active",
	);
	if (clinicas.length === 0) {
		return { erro: "Sua conta existe, mas não está ligada a nenhuma clínica ativa." };
	}

	// Uma clínica só: entra direto. Duas ou mais: escolhe.
	const unica = clinicas.length === 1 ? (clinicas[0]?.tenantId ?? null) : null;
	await abrirSessao(conta.id, unica);
	redirect(unica ? "/" : "/clinicas");
}

export async function escolherClinica(form: FormData): Promise<void> {
	const s = await lerSessao();
	if (!s) redirect("/login");

	const tenantId = String(form.get("tenantId") ?? "");
	// Só entre as clínicas que esta pessoa realmente acessa: o id vem de um
	// formulário, e formulário é entrada do usuário.
	const permitidas = await tenantsForUser(s.userId);
	const alvo = permitidas.find((c) => c.tenantId === tenantId && c.status === "active");
	if (!alvo) redirect("/clinicas");

	await trocarClinica(s, alvo.tenantId);
	redirect("/");
}

export async function sair(): Promise<void> {
	await fecharSessao();
	redirect("/login");
}
