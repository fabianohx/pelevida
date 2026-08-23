import { type SessionPayload, signSession, switchTenant, verifySession } from "@pelevia/core";
import { cookies } from "next/headers";

/**
 * A cola entre o token (puro, em `@pelevia/core`) e o cookie do Next.
 *
 * Nada de lógica de sessão aqui: assinar e conferir é do core, para poder ser
 * testado sem subir o framework. Este arquivo só sabe de cookie.
 */

export const COOKIE = "pelevia_sessao";

function segredo(): string {
	const s = process.env.SESSION_SECRET;
	if (!s || s.length < 32) {
		throw new Error(
			"SESSION_SECRET ausente ou com menos de 32 caracteres. " +
				"Sem segredo forte, qualquer pessoa forja uma sessão de qualquer clínica.",
		);
	}
	return s;
}

export async function lerSessao(): Promise<SessionPayload | null> {
	const jar = await cookies();
	return verifySession(jar.get(COOKIE)?.value, segredo());
}

async function gravar(token: string): Promise<void> {
	const jar = await cookies();
	jar.set(COOKIE, token, {
		httpOnly: true,
		sameSite: "lax",
		secure: process.env.NODE_ENV === "production",
		path: "/",
		maxAge: 60 * 60 * 12,
	});
}

export async function abrirSessao(userId: string, tenantId: string | null): Promise<void> {
	await gravar(signSession({ userId, tenantId }, segredo()));
}

/** Troca a clínica corrente sem novo login e sem renovar a validade. */
export async function trocarClinica(atual: SessionPayload, tenantId: string): Promise<void> {
	await gravar(switchTenant(atual, tenantId, segredo()));
}

export async function fecharSessao(): Promise<void> {
	const jar = await cookies();
	jar.delete(COOKIE);
}
