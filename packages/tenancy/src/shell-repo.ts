import {
	atencaoDoLote,
	type ContadoresDaShell,
	FORA_DA_CONTA_DO_DIA,
	FUSO_PADRAO,
} from "@pelevia/core";
import { sql } from "kysely";
import { lerMedidasDosLotes } from "./estoque-repo";
import type { TenantTx } from "./session";

/**
 * Os contadores do trilho.
 *
 * Um número ao lado do item de menu é uma promessa: **tem coisa aqui esperando
 * por você**. Por isso nem todo item ganha um. "Clientes 1.248" não é um
 * pedido de atenção, é uma estatística — e um trilho onde tudo pisca é um
 * trilho que ninguém lê.
 *
 * Só entra o que decai quando alguém trabalha: oportunidade aberta, o dia de
 * hoje, lote pedindo atenção, pedido de LGPD no prazo.
 */

export async function contadoresDaShell(
	tx: TenantTx,
	agora: Date,
	timezone: string = FUSO_PADRAO,
): Promise<ContadoresDaShell> {
	/**
	 * A régua do que conta como atendimento do dia vem de `FORA_DA_CONTA_DO_DIA`,
	 * a mesma que `resumirDia` usa no título da tela. Traduzi-la para SQL aqui
	 * criaria o bug mais chato de todos: o menu dizendo 9 e o título dizendo 8,
	 * na mesma página.
	 *
	 * Uma consulta só. São quatro números que aparecem em toda página do app:
	 * quatro viagens ao banco por navegação é o tipo de custo que ninguém
	 * percebe até a clínica com quinze anos de histórico reclamar da lentidão.
	 */
	const { rows } = await sql<{ radar: string; agenda: string; privacidade: string }>`
		select
			-- Filtra por rota junto do status, porque é o filtro exato de lerRadar.
			-- Sem a rota, o selo conta o que o guarda-corpo bloqueou e o que o teto
			-- reteve: numa clínica recém-importada o menu dizia 325 e a tela mostrava
			-- 9. É o bug que o comentário acima descreve, com o número grande o
			-- bastante para ninguém achar que era arredondamento.
			(select count(*) from opportunities
			  where route = 'radar' and status = 'open') as radar,
			(select count(*) from appointments
			  where status::text <> all(${sql.val([...FORA_DA_CONTA_DO_DIA])}::text[])
			    and (starts_at at time zone ${timezone})::date
			      = (${agora}::timestamptz at time zone ${timezone})::date) as agenda,
			-- 'open', e não "não é done nem refused": lista negativa deixa passar o
			-- status que alguém adicionar depois, e o selo passa a contar o que já
			-- foi resolvido. A restrição dsr_status_known do banco é quem define a lista.
			(select count(*) from data_subject_requests where status = 'open') as privacidade
	`.execute(tx);

	/**
	 * O estoque não vira `count(*)` com um `where` traduzido para SQL de
	 * propósito. A régua de atenção mora em `atencaoDoLote` — validade antes de
	 * quantidade, e a ordem importa. Reescrevê-la aqui criaria uma segunda
	 * régua, e a que diverge é sempre a que ninguém está lendo.
	 */
	const lotes = await lerMedidasDosLotes(tx);
	const estoque = lotes.filter((l) => atencaoDoLote(l, agora) !== "ok").length;

	return {
		radar: Number(rows[0]?.radar ?? 0),
		agenda: Number(rows[0]?.agenda ?? 0),
		estoque,
		privacidade: Number(rows[0]?.privacidade ?? 0),
	};
}
