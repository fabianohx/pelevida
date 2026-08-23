import type { DecisaoDaFila, NotaNaFila, SituacaoNaFila } from "@pelevia/core";
import { referenciaDaVenda } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A fila de NFS-e contra o banco.
 *
 * `enfileirar` é a **única** coisa que roda na transação da venda, e ela só
 * escreve uma linha. Nada aqui fala com a prefeitura: quem fala é o worker,
 * depois, e é isso que faz uma prefeitura fora do ar não impedir a recepção de
 * fechar a venda.
 */

/**
 * Coloca a venda na fila.
 *
 * `on conflict (sale_id) do nothing`: a mesma venda enfileirada duas vezes
 * seriam dois documentos fiscais do mesmo fato. A unicidade é do banco porque
 * a segunda chamada pode vir de outra requisição.
 */
export async function enfileirar(tx: TenantTx, saleId: string): Promise<string | null> {
	const { rows } = await sql<{ id: string }>`
		insert into invoices (sale_id, reference) values (${saleId}, ${referenciaDaVenda(saleId)})
		on conflict (sale_id) do nothing
		returning id
	`.execute(tx);
	return rows[0]?.id ?? null;
}

function paraNota(r: {
	id: string;
	sale_id: string;
	reference: string;
	status: SituacaoNaFila;
	attempts: number;
	next_attempt_at: Date | null;
	last_error: string | null;
	permanent_failure: boolean;
}): NotaNaFila {
	return {
		id: r.id,
		saleId: r.sale_id,
		referencia: r.reference,
		situacao: r.status,
		tentativas: r.attempts,
		proximaTentativa: r.next_attempt_at === null ? null : new Date(r.next_attempt_at),
		ultimoErro: r.last_error,
		falhaDefinitiva: r.permanent_failure,
	};
}

/**
 * Os campos, sempre qualificados por `invoices.`.
 *
 * O `update ... from alvo` da fila tem duas relações em escopo, e um `id` nu
 * ali é ambíguo. Qualificar sempre custa nada e evita a consulta que funciona
 * em todo lugar menos naquele.
 */
const CAMPOS = sql`invoices.id, invoices.sale_id, invoices.reference, invoices.status,
	invoices.attempts, invoices.next_attempt_at, invoices.last_error, invoices.permanent_failure`;

export async function lerNotaDaVenda(tx: TenantTx, saleId: string): Promise<NotaNaFila | null> {
	const { rows } = await sql<Parameters<typeof paraNota>[0]>`
		select ${CAMPOS} from invoices where sale_id = ${saleId}
	`.execute(tx);
	const r = rows[0];
	return r ? paraNota(r) : null;
}

/**
 * Pega o próximo lote da fila e o marca como em processamento.
 *
 * `for update skip locked`: dois workers rodando ao mesmo tempo pegam lotes
 * diferentes em vez de esperar um pelo outro — e, mais importante, em vez de
 * emitirem a mesma nota duas vezes.
 */
export async function proximoLote(tx: TenantTx, agora: Date, quantas = 20): Promise<NotaNaFila[]> {
	const { rows } = await sql<Parameters<typeof paraNota>[0]>`
		with alvo as (
			select id from invoices
			where status in ('pending','failed')
			  and not permanent_failure
			  and (next_attempt_at is null or next_attempt_at <= ${agora})
			order by next_attempt_at nulls first, created_at
			limit ${quantas}
			for update skip locked
		)
		update invoices set status = 'processing'
		from alvo where invoices.id = alvo.id
		returning ${CAMPOS}
	`.execute(tx);

	return rows.map(paraNota);
}

export interface EmissaoBemSucedida {
	providerId: string | null;
	numero: string | null;
	codigoVerificacao: string | null;
	url: string | null;
	xml: string | null;
}

export async function registrarEmissao(
	tx: TenantTx,
	id: string,
	d: DecisaoDaFila,
	nota: EmissaoBemSucedida,
): Promise<void> {
	await sql`
		update invoices set
			status = ${d.situacao}, attempts = ${d.tentativas}, next_attempt_at = null,
			permanent_failure = false, last_error = null, issued_at = now(),
			provider_id = ${nota.providerId}, numero = ${nota.numero},
			codigo_verificacao = ${nota.codigoVerificacao}, url = ${nota.url}, xml = ${nota.xml}
		where id = ${id}
	`.execute(tx);
}

export async function registrarFalha(tx: TenantTx, id: string, d: DecisaoDaFila): Promise<void> {
	await sql`
		update invoices set
			status = ${d.situacao}, attempts = ${d.tentativas},
			next_attempt_at = ${d.proximaTentativa}, permanent_failure = ${d.falhaDefinitiva},
			last_error = ${d.mensagem}
		where id = ${id}
	`.execute(tx);
}

/**
 * As notas que pararam e precisam de gente.
 *
 * A tela do financeiro mostra esta lista. Falha definitiva que não aparece em
 * lugar nenhum é uma nota que a clínica descobre no mês seguinte, quando o
 * contador pergunta.
 */
export async function lerParadas(tx: TenantTx): Promise<NotaNaFila[]> {
	const { rows } = await sql<Parameters<typeof paraNota>[0]>`
		select ${CAMPOS} from invoices
		where permanent_failure order by created_at desc
	`.execute(tx);
	return rows.map(paraNota);
}

/** Devolve uma nota parada para a fila, depois de alguém corrigir o cadastro. */
export async function reenfileirar(tx: TenantTx, id: string): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update invoices set
			status = 'pending', permanent_failure = false, attempts = 0,
			next_attempt_at = null, last_error = null
		where id = ${id} and permanent_failure
		returning id
	`.execute(tx);
	return rows.length > 0;
}
