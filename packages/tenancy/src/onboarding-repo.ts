import { SERVICOS_DE_PARTIDA } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O que uma clínica nova recebe no primeiro minuto.
 *
 * Catálogo vazio é o que faz a clínica desistir no dia em que estava mais
 * disposta: são quarenta cadastros antes de a primeira tela fazer sentido.
 *
 * Tudo entra **marcado para revisão** (`interval_source` diferente de
 * `clinic`): o intervalo de retorno é o que o motor usa para saber quem está
 * atrasada, e um chute nosso não pode virar mensagem sem alguém confirmar.
 */

export async function semearServicos(tx: TenantTx): Promise<number> {
	const { rows } = await sql<{ n: string }>`select count(*) as n from services`.execute(tx);
	/** Idempotente: rodar duas vezes no onboarding não duplica o catálogo. */
	if (Number(rows[0]?.n ?? 0) > 0) return 0;

	for (const s of SERVICOS_DE_PARTIDA) {
		await sql`
			insert into services
				(name, duration_minutes, price_cents, category, return_interval_days,
				 interval_source, privacy_class)
			values (${s.nome}, ${s.duracaoMinutos}, 0, ${s.categoria},
			        ${s.intervaloDeRetornoDias}, ${s.fonteDoIntervalo}, ${s.privacidade})
		`.execute(tx);
	}

	return SERVICOS_DE_PARTIDA.length;
}

export interface ServicoParaRevisar {
	id: string;
	nome: string;
	categoria: string | null;
	intervaloDias: number | null;
	fonte: string;
	precoCents: number;
}

/**
 * O que ainda não foi confirmado pela clínica.
 *
 * `interval_source <> 'clinic'` é a régua: qualquer coisa que o sistema chutou
 * é chute até alguém olhar. Preço zero também entra — um serviço a R$ 0 no
 * caixa é o erro que aparece na frente da cliente.
 */
export async function servicosParaRevisar(tx: TenantTx): Promise<ServicoParaRevisar[]> {
	const { rows } = await sql<{
		id: string;
		name: string;
		category: string | null;
		return_interval_days: number | null;
		interval_source: string;
		price_cents: string;
	}>`
		select id, name, category, return_interval_days, interval_source, price_cents
		from services
		where active and (interval_source <> 'clinic' or price_cents = 0)
		order by category, name
	`.execute(tx);

	return rows.map((r) => ({
		id: r.id,
		nome: r.name,
		categoria: r.category,
		intervaloDias: r.return_interval_days,
		fonte: r.interval_source,
		precoCents: Number(r.price_cents),
	}));
}

/**
 * A clínica confirma um serviço.
 *
 * Confirmar grava `interval_source = 'clinic'` — mesmo quando ela não mudou o
 * número. É a diferença entre "ninguém olhou" e "alguém olhou e concordou", e
 * só a segunda tira o serviço da lista.
 */
export async function confirmarServico(
	tx: TenantTx,
	id: string,
	s: { intervaloDias: number | null; precoCents: number },
): Promise<boolean> {
	const { rows } = await sql<{ id: string }>`
		update services
		set return_interval_days = ${s.intervaloDias},
		    price_cents = ${s.precoCents},
		    interval_source = 'clinic'
		where id = ${id}
		returning id
	`.execute(tx);
	return rows.length > 0;
}
