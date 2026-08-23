import { sql } from "kysely";
import { controlDb } from "./control";

/**
 * Como um provedor externo encontra a clínica certa.
 *
 * O Asaas manda o webhook sabendo só o id da assinatura. Ele não sabe de shard
 * nem de schema, e não deveria: `external_refs` no banco de controle é a
 * tradução, e é o único caminho — procurar a assinatura varrendo schemas seria
 * uma consulta por clínica a cada webhook, e um vazamento de quantas clínicas
 * existem para quem cronometrar a resposta.
 *
 * A referência é gravada **na mesma transação** em que a assinatura é criada
 * do nosso lado. Gravada depois, um webhook que chega antes não acha ninguém.
 */

export type Provedor = "asaas" | "meta" | "focus_nfe";

export async function registrarReferencia(
	provider: Provedor,
	externalId: string,
	tenantId: string,
): Promise<void> {
	await sql`
		insert into external_refs (provider, external_id, tenant_id)
		values (${provider}, ${externalId}, ${tenantId})
		on conflict (provider, external_id) do update set tenant_id = excluded.tenant_id
	`.execute(controlDb());
}

/**
 * A clínica de uma referência externa, ou `null`.
 *
 * `null` é resposta legítima e comum: webhook de teste do painel do provedor,
 * assinatura de uma clínica já removida, reentrega antiga. Quem chama descarta
 * com 200 — devolver erro faria o provedor reentregar para sempre.
 */
export async function clinicaDaReferencia(
	provider: Provedor,
	externalId: string,
): Promise<string | null> {
	const { rows } = await sql<{ tenant_id: string }>`
		select tenant_id from external_refs
		where provider = ${provider} and external_id = ${externalId}
	`.execute(controlDb());
	return rows[0]?.tenant_id ?? null;
}

export async function esquecerReferencia(provider: Provedor, externalId: string): Promise<void> {
	await sql`
		delete from external_refs where provider = ${provider} and external_id = ${externalId}
	`.execute(controlDb());
}
