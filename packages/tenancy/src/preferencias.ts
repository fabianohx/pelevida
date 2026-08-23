import { sql } from "kysely";
import { controlDb } from "./control";

/**
 * O layout de tela que a pessoa escolheu.
 *
 * No banco de controle, chaveado por pessoa: a mesma recepcionista pode atender
 * duas clínicas do grupo, e escolher as colunas duas vezes seria trabalho
 * repetido sem motivo.
 *
 * O que entra aqui é **layout**, nunca dado de clínica. Uma preferência que
 * guardasse, por exemplo, o nome da última cliente aberta atravessaria a
 * fronteira entre clínicas — e este banco não tem `search_path` para proteger.
 */

export async function lerPreferencia<T>(userId: string, chave: string): Promise<T | null> {
	const { rows } = await sql<{ value: T }>`
		select value from user_preferences where user_id = ${userId} and key = ${chave}
	`.execute(controlDb());
	return rows[0]?.value ?? null;
}

export async function gravarPreferencia(
	userId: string,
	chave: string,
	valor: unknown,
): Promise<void> {
	await sql`
		insert into user_preferences (user_id, key, value)
		values (${userId}, ${chave}, ${JSON.stringify(valor)}::jsonb)
		on conflict (user_id, key) do update
		set value = excluded.value, updated_at = now()
	`.execute(controlDb());
}
