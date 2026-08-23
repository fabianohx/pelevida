import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * O token de sessão: JSON assinado com HMAC-SHA256.
 *
 * Sem JWT e sem biblioteca. O que precisamos é "este payload saiu daqui e não
 * foi adulterado", e é literalmente isso que um HMAC faz. JWT traria negociação
 * de algoritmo — a família de vulnerabilidades `alg: none` — para resolver um
 * problema que não temos.
 *
 * **O payload não é secreto**, só é autêntico. Por isso ele carrega o id do
 * usuário e da clínica corrente, e nada mais.
 */

export interface SessionPayload {
	/** `users.id` do plano de controle. */
	userId: string;
	/** Clínica corrente. Trocar de clínica reemite o token, sem novo login. */
	tenantId: string | null;
	/** Segundos desde a época. */
	iat: number;
	exp: number;
}

export const SESSION_TTL_S = 60 * 60 * 12;

function assinar(corpo: string, segredo: string): string {
	return createHmac("sha256", segredo).update(corpo).digest("base64url");
}

export function signSession(
	payload: Omit<SessionPayload, "iat" | "exp">,
	segredo: string,
	agoraMs = Date.now(),
): string {
	const iat = Math.floor(agoraMs / 1000);
	const completo: SessionPayload = { ...payload, iat, exp: iat + SESSION_TTL_S };
	const corpo = Buffer.from(JSON.stringify(completo)).toString("base64url");
	return `${corpo}.${assinar(corpo, segredo)}`;
}

/**
 * Devolve o payload ou `null`. Nunca lança e nunca diz **por que** falhou —
 * assinatura inválida e token expirado são a mesma resposta para quem está de
 * fora.
 */
export function verifySession(
	token: string | undefined,
	segredo: string,
	agoraMs = Date.now(),
): SessionPayload | null {
	if (!token) return null;

	const ponto = token.lastIndexOf(".");
	if (ponto <= 0) return null;

	const corpo = token.slice(0, ponto);
	const assinatura = token.slice(ponto + 1);

	const esperada = Buffer.from(assinar(corpo, segredo), "base64url");
	let recebida: Buffer;
	try {
		recebida = Buffer.from(assinatura, "base64url");
	} catch {
		return null;
	}
	// Comparar tamanhos antes evita o throw do timingSafeEqual, que por si só
	// já seria um canal lateral.
	if (recebida.length !== esperada.length) return null;
	if (!timingSafeEqual(recebida, esperada)) return null;

	try {
		const p = JSON.parse(Buffer.from(corpo, "base64url").toString()) as SessionPayload;
		if (typeof p.userId !== "string" || typeof p.exp !== "number") return null;
		if (p.exp * 1000 <= agoraMs) return null;
		return p;
	} catch {
		return null;
	}
}

/**
 * Troca a clínica corrente mantendo a sessão.
 *
 * É o que faz o critério "uma pessoa com acesso a duas clínicas em shards
 * diferentes troca sem novo login" funcionar: o shard não aparece no token, só
 * o id da clínica. Onde ela mora é problema do `locate`, e pode mudar embaixo
 * de uma sessão aberta sem que ela perceba.
 *
 * **A validade não é renovada.** Trocar de clínica não pode virar uma sessão
 * eterna para quem clica de hora em hora.
 */
export function switchTenant(atual: SessionPayload, tenantId: string, segredo: string): string {
	const corpo = Buffer.from(JSON.stringify({ ...atual, tenantId })).toString("base64url");
	return `${corpo}.${assinar(corpo, segredo)}`;
}
