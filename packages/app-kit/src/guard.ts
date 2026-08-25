import { type Action, assertCan, type Role } from "@pelevia/core";
import {
	contextoDaClinica,
	type Located,
	nomeDaClinicaAtiva,
	type TenantTx,
	withTenant,
} from "@pelevia/tenancy";
import { redirect } from "next/navigation";
import { lerSessao } from "./session";

/**
 * O portão de toda página e todo handler.
 *
 * Existe para que "resolver a clínica e embrulhar em `withTenant`" seja o
 * caminho mais curto, e não uma disciplina que alguém lembra. Caminho curto que
 * é o certo é a única forma de regra que sobrevive a pressa.
 */

export interface Contexto {
	userId: string;
	tenantId: string;
	role: Role;
	/** Quem entrou e onde, para o trilho. Sai da mesma linha que o papel. */
	usuario: string;
	clinica: string;
	cidade: string | null;
	uf: string | null;
}

/** Sessão válida, ou vai para o login. */
export async function exigirSessao(): Promise<{ userId: string; tenantId: string | null }> {
	const s = await lerSessao();
	if (!s) redirect("/login");
	return { userId: s.userId, tenantId: s.tenantId };
}

/** Sessão com clínica escolhida e papel resolvido. */
export async function exigirClinica(): Promise<Contexto> {
	const s = await exigirSessao();
	if (!s.tenantId) redirect("/clinicas");

	const c = await contextoDaClinica(s.userId, s.tenantId);
	// Acesso removido, ou clínica suspensa, com sessão ainda aberta: volta para
	// a escolha em vez de mostrar uma tela vazia.
	if (!c) redirect("/clinicas");

	return { userId: s.userId, tenantId: s.tenantId, ...c };
}

/**
 * O único caminho até o dado de uma clínica dentro do app.
 *
 * Confere a permissão **antes** de abrir a transação: negar depois de já ter
 * lido é tarde, e negar depois de já ter escrito é pior.
 *
 * O terceiro argumento é a **localização** da clínica, e o que mais importa
 * dela é o fuso. Quem precisa da hora local — "hoje" da agenda, o horário em
 * que uma mensagem pode sair — precisava abrir um `withTenant` próprio só para
 * alcançá-lo, e um caminho paralelo ao portão é como o portão deixa de ser o
 * único caminho.
 */
export async function comClinica<T>(
	action: Action,
	fn: (tx: TenantTx, ctx: Contexto, loc: Located) => Promise<T>,
): Promise<T> {
	const ctx = await exigirClinica();
	assertCan(ctx.role, action);
	return withTenant(ctx.tenantId, (tx, loc) => fn(tx, ctx, loc));
}

/**
 * O portão de quem não tem sessão, mas tem um convite.
 *
 * Existe um caso — um só — em que alguém de fora precisa alcançar o dado de uma
 * clínica: a página de consentimento de contato, que a cliente abre por um link
 * que só ela recebeu. Não há login a exigir; há um segredo a apresentar.
 *
 * Sem este portão, essa página chamaria `withTenant` com uma string vinda da
 * URL, e a única coisa entre um id chutado e uma transação aberta seria o
 * cuidado de quem escreveu a página. Aqui a checagem mora num lugar:
 *
 * 1. o id tem que ter forma de UUID — o `nomeDaClinicaAtiva` recusa antes de ir
 *    ao banco;
 * 2. a clínica tem que existir e estar **ativa**;
 * 3. clínica inexistente e clínica suspensa devolvem `null` igual, porque
 *    distinguir conta a quem enumera ids que aquele existiu.
 *
 * **Este portão não concede nada.** Quem chama continua responsável pelo
 * segredo — o token — e é ele que decide de qual cliente é a linha. O que este
 * portão garante é só que a transação abre na clínica certa, ou não abre.
 */
export async function comConvite<T>(
	tenantId: string,
	fn: (tx: TenantTx, clinica: string) => Promise<T>,
): Promise<T | null> {
	const clinica = await nomeDaClinicaAtiva(tenantId);
	if (clinica === null) return null;

	try {
		return await withTenant(tenantId, (tx) => fn(tx, clinica));
	} catch {
		/**
		 * Clínica no catálogo e shard fora. Devolve `null` como as outras falhas:
		 * quem chama mostra "peça um link novo", que é a única coisa acionável
		 * para quem está do outro lado.
		 */
		return null;
	}
}
