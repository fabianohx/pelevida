import type { CorpoClinico, Modelo, RegistroClinico, RegistroParaGravar } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O prontuário contra o banco.
 *
 * Só há `insert` e `select` aqui. Não existe função de atualizar nem de
 * apagar, e isso não é esquecimento: o gatilho no banco recusaria, mas antes
 * disso não deve haver o que chamar. A regra vale mais quando não há como
 * quebrá-la por engano.
 */

export async function gravarRegistro(tx: TenantTx, r: RegistroParaGravar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into clinical_records
			(client_id, attendance_id, author_id, template, body, content_hash, supersedes)
		values (${r.clientId}, ${r.attendanceId}, ${r.authorId}, ${r.template},
		        ${JSON.stringify(r.body)}::jsonb, ${r.contentHash}, ${r.supersedes})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/**
 * Tudo que já foi escrito para esta cliente, em ordem.
 *
 * Devolve a cadeia inteira, inclusive o que já foi corrigido. Filtrar aqui
 * seria decidir por quem lê — e a linha corrigida é justamente a que responde
 * "o que estava escrito antes".
 */
export async function lerCadeia(tx: TenantTx, clientId: string): Promise<RegistroClinico[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		attendance_id: string | null;
		author_id: string;
		template: Modelo;
		body: CorpoClinico;
		content_hash: Uint8Array;
		supersedes: string | null;
		created_at: Date;
	}>`
		select id, client_id, attendance_id, author_id, template, body,
		       content_hash, supersedes, created_at
		from clinical_records where client_id = ${clientId}
		order by created_at, id
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		attendanceId: r.attendance_id,
		authorId: r.author_id,
		template: r.template,
		body: r.body,
		contentHash: r.content_hash,
		supersedes: r.supersedes,
		criadoEm: new Date(r.created_at),
	}));
}

/** Se já existe correção apontando para este registro. */
export async function foiCorrigido(tx: TenantTx, id: string): Promise<boolean> {
	const { rows } = await sql<{ existe: boolean }>`
		select exists (select 1 from clinical_records where supersedes = ${id}) as existe
	`.execute(tx);
	return rows[0]?.existe === true;
}

export interface AnexoParaGravar {
	recordId: string;
	objectKey: string;
	mime: string;
	bytes: number;
	contentHash: Buffer;
	/** `antes` | `depois` | `documento`. É o que o guarda-corpo lê. */
	kind?: string;
}

/**
 * O anexo guarda a referência, nunca o arquivo.
 *
 * O binário vive no armazenamento de objetos com prefixo por clínica; o hash
 * fica aqui para provar que a foto de hoje é a de então.
 */
export async function anexar(tx: TenantTx, a: AnexoParaGravar): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into clinical_attachments (record_id, object_key, mime, bytes, content_hash, kind)
		values (${a.recordId}, ${a.objectKey}, ${a.mime}, ${a.bytes}, ${a.contentHash},
		        ${a.kind ?? "documento"})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}
