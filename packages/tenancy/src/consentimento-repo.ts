import type { DecisaoDeContato } from "@pelevia/core";
import { novoLink, resumoDoToken } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Os links de consentimento contra o banco.
 *
 * O que este arquivo protege é a diferença entre uma prova de consentimento e
 * um `update` numa coluna booleana. Marcar `consent_contact = true` sem saber
 * quando, por qual link e o que a pessoa respondeu não é consentimento — é uma
 * clínica dizendo que tem consentimento.
 */

export interface LinkGerado {
	clientId: string;
	nome: string;
	telefone: string | null;
	/** O valor cru. Sai daqui para a tela **uma vez** e nunca é guardado. */
	token: string;
}

/**
 * Gera link para quem ainda não decidiu.
 *
 * Fica de fora: quem já autorizou, quem pediu para sair, quem foi anonimizada,
 * e quem já tem um link aberto — reemitir daria duas provas possíveis para a
 * mesma pergunta, e a clínica não saberia qual delas a pessoa leu.
 *
 * **Sem telefone também fica de fora.** O link precisa chegar em algum lugar, e
 * gerar um que ninguém vai receber só enche a tabela de linhas abertas que
 * bloqueiam a reemissão quando o telefone for cadastrado.
 */
export async function gerarLinks(tx: TenantTx, agora: Date, limite = 2000): Promise<LinkGerado[]> {
	const { rows: alvos } = await sql<{ id: string; name: string; phone_e164: string | null }>`
		select c.id, c.name, c.phone_e164
		from clients c
		where c.anonymized_at is null
		  and c.opted_out_at is null
		  and not c.consent_contact
		  and c.phone_e164 is not null
		  and not exists (
			select 1 from consent_links l
			where l.client_id = c.id and l.decided_at is null
		  )
		order by c.name
		limit ${limite}
	`.execute(tx);

	if (alvos.length === 0) return [];

	const links = alvos.map((a) => ({ alvo: a, link: novoLink(agora) }));

	/**
	 * Em lote, por `unnest`. Um `insert` por cliente numa base de mil e
	 * quinhentas é mil e quinhentas idas ao banco dentro de uma transação — o
	 * mesmo erro que a importação do Belle já pagou uma vez.
	 */
	await sql`
		insert into consent_links (client_id, token_hash, expires_at)
		select * from unnest(
			${links.map((l) => l.alvo.id)}::uuid[],
			${links.map((l) => l.link.hash)}::bytea[],
			${links.map((l) => l.link.expiraEm)}::timestamptz[]
		)
	`.execute(tx);

	return links.map((l) => ({
		clientId: l.alvo.id,
		nome: l.alvo.name,
		telefone: l.alvo.phone_e164,
		token: l.link.token,
	}));
}

export interface LinkEncontrado {
	id: string;
	clientId: string;
	expiraEm: Date;
	decididoEm: Date | null;
	/** O que ela respondeu. A página confirma **qual** decisão, não só que houve uma. */
	decisao: DecisaoDeContato | null;
	/**
	 * Se a cliente já tinha pedido para sair.
	 *
	 * Vem junto porque opt-out ganha do "sim" deste link, e a página precisa
	 * saber disso para não confirmar um contato que não vai acontecer. É o único
	 * caso em que a decisão registrada e o efeito dela divergem.
	 */
	saiu: boolean;
}

/**
 * Acha o link pelo token.
 *
 * A busca é pelo **resumo**, num índice único. O token cru nunca entra numa
 * consulta e nunca aparece num plano de execução ou num log de query lenta.
 */
export async function acharLink(tx: TenantTx, token: string): Promise<LinkEncontrado | null> {
	const { rows } = await sql<{
		id: string;
		client_id: string;
		expires_at: Date;
		decided_at: Date | null;
		decision: DecisaoDeContato | null;
		saiu: boolean;
	}>`
		select l.id, l.client_id, l.expires_at, l.decided_at, l.decision,
		       (c.opted_out_at is not null) as saiu
		from consent_links l
		join clients c on c.id = l.client_id
		where l.token_hash = ${resumoDoToken(token)}
	`.execute(tx);

	const r = rows[0];
	if (r === undefined) return null;

	return {
		id: r.id,
		clientId: r.client_id,
		expiraEm: new Date(r.expires_at),
		decididoEm: r.decided_at === null ? null : new Date(r.decided_at),
		decisao: r.decision,
		saiu: r.saiu,
	};
}

/**
 * Registra a decisão e move a cliente junto.
 *
 * As duas escritas na mesma transação, e é o ponto da função: a linha de prova
 * e o estado que o guarda-corpo lê **não podem** divergir. Um `consent_contact`
 * verdadeiro sem link que o explique é exatamente o que a auditoria vem
 * procurar.
 *
 * O `where decided_at is null` é a idempotência: recarregar a página não
 * reescreve nada, e o segundo clique lê `ja_decidido` em vez de trocar a
 * resposta que já vale.
 */
export async function registrarDecisao(
	tx: TenantTx,
	linkId: string,
	decisao: DecisaoDeContato,
	agora: Date,
): Promise<boolean> {
	const { rows } = await sql<{ client_id: string }>`
		update consent_links
		set decided_at = ${agora}, decision = ${decisao}
		where id = ${linkId}::uuid and decided_at is null
		returning client_id
	`.execute(tx);

	const clientId = rows[0]?.client_id;
	if (clientId === undefined) return false;

	if (decisao === "granted") {
		/**
		 * **Não mexe em `opted_out_at`.** Um gatilho de `0018_channels` recusa
		 * voltá-lo a nulo — "quem pediu para sair, saiu" — e a regra é mais forte
		 * que este caminho: `podeReceberMensagem` põe opt-out acima de tudo.
		 *
		 * Quem saiu e depois clica num link antigo tem a resposta **registrada**,
		 * porque ela aconteceu, e continua fora. Não é conflito: é a ordem de
		 * precedência que o produto já tinha, aplicada.
		 */
		await sql`
			update clients set consent_contact = true, consent_at = ${agora}
			where id = ${clientId}::uuid
		`.execute(tx);
	} else {
		/**
		 * Recusa vira `opted_out_at`, e não só `consent_contact = false`.
		 *
		 * A diferença importa no guarda-corpo: sem consentimento é "ainda não
		 * perguntamos", e opt-out é "ela disse não". A primeira regra permite
		 * perguntar de novo; a segunda não. Tratar recusa como ausência faria a
		 * clínica mandar um segundo link para quem acabou de recusar.
		 */
		await sql`
			update clients set consent_contact = false, opted_out_at = ${agora}
			where id = ${clientId}::uuid
		`.execute(tx);
	}

	return true;
}

export interface PlacarDoConsentimento {
	autorizados: number;
	semConsentimento: number;
	recusaram: number;
	/** Link mandado e ainda sem resposta. */
	aguardando: number;
	/** Sem telefone: não dá para mandar link para elas. */
	semTelefone: number;
}

/**
 * O placar, numa consulta.
 *
 * `semConsentimento` **exclui** quem já tem link aberto, senão a mesma pessoa
 * apareceria nos dois números e a soma passaria do total de clientes — que é o
 * tipo de tela que faz a dona parar de acreditar no resto.
 */
export async function placarDoConsentimento(tx: TenantTx): Promise<PlacarDoConsentimento> {
	const { rows } = await sql<{
		autorizados: string;
		sem: string;
		recusaram: string;
		aguardando: string;
		sem_telefone: string;
	}>`
		with aberto as (
			select distinct client_id from consent_links where decided_at is null
		)
		select
			count(*) filter (where c.consent_contact)::text as autorizados,
			count(*) filter (
				where not c.consent_contact and c.opted_out_at is null
				  and c.phone_e164 is not null and a.client_id is null
			)::text as sem,
			count(*) filter (where c.opted_out_at is not null)::text as recusaram,
			count(*) filter (where a.client_id is not null)::text as aguardando,
			count(*) filter (
				where not c.consent_contact and c.opted_out_at is null and c.phone_e164 is null
			)::text as sem_telefone
		from clients c
		left join aberto a on a.client_id = c.id
		where c.anonymized_at is null
	`.execute(tx);

	const r = rows[0];
	return {
		autorizados: Number(r?.autorizados ?? 0),
		semConsentimento: Number(r?.sem ?? 0),
		recusaram: Number(r?.recusaram ?? 0),
		aguardando: Number(r?.aguardando ?? 0),
		semTelefone: Number(r?.sem_telefone ?? 0),
	};
}
