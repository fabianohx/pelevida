import type { ControlDatabase, TenantRole } from "@pelevia/db";
import type { Kysely } from "kysely";
import { controlDb } from "./control";

/**
 * Leituras do plano de controle ligadas a quem entra no sistema.
 *
 * Moram aqui, e não em `packages/core`, porque tocam banco — e a regra 1 diz
 * que isso é privilégio da tenancy. O `core` fica com a decisão (o que cada
 * papel pode), que é a parte que precisa ser testável sem banco.
 */

export interface ContaEncontrada {
	id: string;
	email: string;
	name: string;
	passwordHash: string | null;
}

export interface AcessoAClinica {
	tenantId: string;
	tenantName: string;
	role: TenantRole;
	timezone: string;
	/** `suspended` e `closed` aparecem na lista, mas não deixam entrar. */
	status: string;
}

export async function findAccountByEmail(
	email: string,
	control: Kysely<ControlDatabase> = controlDb(),
): Promise<ContaEncontrada | null> {
	// `users.email` é citext: a comparação já ignora maiúscula no banco.
	const r = await control
		.selectFrom("users")
		.select(["id", "email", "name", "password_hash"])
		.where("email", "=", email.trim())
		.executeTakeFirst();

	return r ? { id: r.id, email: r.email, name: r.name, passwordHash: r.password_hash } : null;
}

/**
 * As clínicas que esta pessoa acessa, com o papel em cada uma.
 *
 * Uma pessoa pode trabalhar em duas clínicas, e elas podem estar em shards
 * diferentes. Esta consulta não sabe nem se importa: `datasource_id` não sai
 * daqui, e é o `locate` que resolve isso na hora do uso.
 */
export async function tenantsForUser(
	userId: string,
	control: Kysely<ControlDatabase> = controlDb(),
): Promise<AcessoAClinica[]> {
	const rows = await control
		.selectFrom("user_tenant_access as a")
		.innerJoin("tenants as t", "t.id", "a.tenant_id")
		.select(["t.id as tenantId", "t.name as tenantName", "a.role", "t.timezone", "t.status"])
		.where("a.user_id", "=", userId)
		.orderBy("t.name")
		.execute();

	return rows.map((r) => ({
		tenantId: r.tenantId,
		tenantName: r.tenantName,
		role: r.role,
		timezone: r.timezone,
		status: r.status,
	}));
}

export interface ContextoDaClinica {
	role: TenantRole;
	usuario: string;
	clinica: string;
	/** `null` quando a clínica não preencheu a praça. O trilho omite a linha. */
	cidade: string | null;
	uf: string | null;
}

/**
 * Quem é a pessoa, onde ela está e o que ela pode — numa consulta.
 *
 * `null` também quando a clínica não está ativa. Quem chama não precisa
 * lembrar de checar status: a resposta já é "não pode".
 *
 * O papel e o cabeçalho do trilho saem juntos porque saem da mesma linha. Eram
 * duas funções e dois `round trip` ao controle em **toda navegação** — o portão
 * pedia o papel, o trilho pedia o nome, e o `join` era o mesmo.
 */
export async function contextoDaClinica(
	userId: string,
	tenantId: string,
	control: Kysely<ControlDatabase> = controlDb(),
): Promise<ContextoDaClinica | null> {
	const r = await control
		.selectFrom("users as u")
		.innerJoin("user_tenant_access as a", "a.user_id", "u.id")
		.innerJoin("tenants as t", "t.id", "a.tenant_id")
		.select(["a.role", "t.status", "u.name as usuario", "t.name as clinica", "t.city", "t.state"])
		.where("u.id", "=", userId)
		.where("t.id", "=", tenantId)
		.executeTakeFirst();

	if (r?.status !== "active") return null;
	return {
		role: r.role,
		usuario: r.usuario,
		clinica: r.clinica,
		cidade: r.city,
		uf: r.state,
	};
}

/**
 * O nome de uma clínica ativa, sem sessão.
 *
 * Existe para a página pública de consentimento, que é o único lugar do produto
 * onde alguém de fora precisa saber de quem é o convite. Devolve **só o nome**:
 * é o mínimo para a pessoa reconhecer quem está perguntando, e nada mais
 * atravessa a fronteira sem alguém logado.
 *
 * `null` para clínica inexistente **e** para clínica inativa, a mesma resposta
 * de propósito: distinguir as duas conta a quem enumera ids que aquele existiu.
 */
export async function nomeDaClinicaAtiva(
	tenantId: string,
	control: Kysely<ControlDatabase> = controlDb(),
): Promise<string | null> {
	if (!/^[0-9a-f-]{36}$/i.test(tenantId)) return null;

	const r = await control
		.selectFrom("tenants")
		.select(["name", "status"])
		.where("id", "=", tenantId)
		.executeTakeFirst();

	return r?.status === "active" ? r.name : null;
}
