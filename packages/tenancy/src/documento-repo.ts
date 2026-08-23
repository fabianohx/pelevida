import type {
	AssinaturaParaGravar,
	DocumentoAssinado,
	EspecieDeDocumento,
	MetodoDeIdentidade,
	ModeloDeDocumento,
} from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Documentos assinados contra o banco.
 *
 * A cadeia é por schema, e por schema é por clínica. `assinar` trava a tabela
 * antes de ler o último elo: duas assinaturas simultâneas que leem o mesmo
 * anterior produzem dois documentos apontando para o mesmo elo, e uma cadeia
 * que bifurca não confere nunca mais.
 */

export async function criarModelo(
	tx: TenantTx,
	m: Omit<ModeloDeDocumento, "id" | "versao">,
): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into document_templates (kind, title, body_md, active)
		values (${m.especie}, ${m.titulo}, ${m.corpoMd}, ${m.ativo})
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/**
 * Edita o modelo subindo a versão.
 *
 * A versão sobe sempre, mesmo em correção de vírgula: o documento assinado
 * guarda a versão que assinou, e "qual texto ela viu" precisa ter resposta
 * anos depois. Versão que às vezes sobe é versão que não responde nada.
 */
export async function editarModelo(
	tx: TenantTx,
	id: string,
	m: Pick<ModeloDeDocumento, "titulo" | "corpoMd" | "ativo">,
): Promise<number> {
	const { rows } = await sql<{ version: number }>`
		update document_templates
		set title = ${m.titulo}, body_md = ${m.corpoMd}, active = ${m.ativo},
		    version = version + 1
		where id = ${id}
		returning version
	`.execute(tx);
	return rows[0]?.version as number;
}

export async function lerModelos(tx: TenantTx, apenasAtivos = false): Promise<ModeloDeDocumento[]> {
	const { rows } = await sql<{
		id: string;
		kind: EspecieDeDocumento;
		title: string;
		body_md: string;
		version: number;
		active: boolean;
	}>`
		select id, kind, title, body_md, version, active
		from document_templates
		where ${apenasAtivos ? sql`active` : sql`true`}
		order by kind, title
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		especie: r.kind,
		titulo: r.title,
		corpoMd: r.body_md,
		versao: r.version,
		ativo: r.active,
	}));
}

/**
 * O último elo da cadeia, **com a tabela travada**.
 *
 * `pg_advisory_xact_lock` e não `for update`: o que precisa ser serializado é a
 * operação "ler o último e inserir depois dele", e não existe linha para travar
 * quando a cadeia está vazia. O cadeado é liberado no fim da transação.
 */
async function travarCadeiaELerUltimo(tx: TenantTx): Promise<Uint8Array | null> {
	/** Uma constante qualquer; o que importa é ser a mesma para toda a clínica. */
	await sql`select pg_advisory_xact_lock(hashtext(current_schema() || ':cadeia'))`.execute(tx);

	const { rows } = await sql<{ chain_hash: Uint8Array }>`
		select chain_hash from signed_documents order by chain_seq desc limit 1
	`.execute(tx);
	return rows[0]?.chain_hash ?? null;
}

export async function ultimoElo(tx: TenantTx): Promise<Uint8Array | null> {
	return travarCadeiaELerUltimo(tx);
}

export async function gravarAssinatura(
	tx: TenantTx,
	d: AssinaturaParaGravar,
): Promise<{ id: string; chainSeq: number }> {
	const { rows } = await sql<{ id: string; chain_seq: string }>`
		insert into signed_documents
			(client_id, template_id, template_version, rendered_body, signature_png,
			 signed_at, signer_ip, signer_user_agent, identity_method, identity_proof,
			 content_hash, chain_prev_hash, chain_hash)
		values (${d.clientId}, ${d.templateId}, ${d.templateVersion}, ${d.corpo},
		        ${Buffer.from(d.assinaturaPng)}, ${d.evidencia.assinadoEm},
		        ${d.evidencia.ip}::inet, ${d.evidencia.userAgent}, ${d.evidencia.metodo},
		        ${d.evidencia.prova === null ? null : JSON.stringify(d.evidencia.prova)},
		        ${d.contentHash}, ${d.chainPrevHash === null ? null : Buffer.from(d.chainPrevHash)},
		        ${d.chainHash})
		returning id, chain_seq
	`.execute(tx);

	const r = rows[0];
	return { id: r?.id as string, chainSeq: Number(r?.chain_seq) };
}

/**
 * A cadeia inteira de documentos assinados.
 *
 * O nome é longo porque `lerCadeia` já é a cadeia de correções do prontuário.
 * Duas cadeias diferentes com o mesmo nome no mesmo pacote é convite a chamar
 * a errada.
 */
export async function lerCadeiaDeDocumentos(tx: TenantTx): Promise<DocumentoAssinado[]> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		template_id: string;
		template_version: number;
		rendered_body: string;
		signature_png: Uint8Array;
		signed_at: Date;
		signer_ip: string;
		signer_user_agent: string;
		identity_method: MetodoDeIdentidade;
		identity_proof: Record<string, string> | null;
		content_hash: Uint8Array;
		chain_prev_hash: Uint8Array | null;
		chain_hash: Uint8Array;
		chain_seq: string;
	}>`
		select id, client_id, template_id, template_version, rendered_body, signature_png,
		       signed_at, host(signer_ip) as signer_ip, signer_user_agent, identity_method,
		       identity_proof, content_hash, chain_prev_hash, chain_hash, chain_seq
		from signed_documents
		order by chain_seq
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		clientId: r.client_id,
		templateId: r.template_id,
		templateVersion: r.template_version,
		corpo: r.rendered_body,
		assinaturaPng: r.signature_png,
		evidencia: {
			assinadoEm: new Date(r.signed_at),
			ip: r.signer_ip,
			userAgent: r.signer_user_agent,
			metodo: r.identity_method,
			prova: r.identity_proof,
		},
		contentHash: r.content_hash,
		chainPrevHash: r.chain_prev_hash,
		chainHash: r.chain_hash,
		chainSeq: Number(r.chain_seq),
	}));
}

export async function lerDocumentosDaCliente(
	tx: TenantTx,
	clientId: string,
): Promise<DocumentoAssinado[]> {
	return (await lerCadeiaDeDocumentos(tx)).filter((d) => d.clientId === clientId);
}
