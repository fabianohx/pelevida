import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * O atalho contra o banco.
 *
 * Só as consultas das intenções que o catálogo do atalho aceita, e **uma**
 * escrita: a remarcação, que só roda depois de a pessoa confirmar a proposta.
 * Nenhuma função aqui cria cliente, fecha venda ou emite nota — não existe o
 * que chamar.
 */

export interface RespostaDoAtalho {
	texto: string;
	/** A conta, quando o número tem uma. Toda resposta com número tem. */
	conta: string | null;
}

function reais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export async function receitaDoMesCorrente(tx: TenantTx, agora: Date): Promise<RespostaDoAtalho> {
	const inicio = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1));

	const { rows } = await sql<{ total: string; n: string }>`
		select coalesce(sum(net_cents), 0) as total, count(*) as n
		from sales_revenue
		where sold_at >= ${inicio} and sold_at <= ${agora}
	`.execute(tx);

	const total = Number(rows[0]?.total ?? 0);
	const n = Number(rows[0]?.n ?? 0);

	if (n === 0) return { texto: "Nenhuma venda neste mês ainda.", conta: null };

	return {
		texto: `Entraram ${reais(total)} neste mês.`,
		conta: `${n} ${n === 1 ? "venda" : "vendas"}, sem contar as canceladas`,
	};
}

export async function agendaDeHoje(tx: TenantTx, agora: Date): Promise<RespostaDoAtalho> {
	const dia = agora.toISOString().slice(0, 10);

	const { rows } = await sql<{ total: string; confirmados: string; primeira: string | null }>`
		select count(*) as total,
		       count(*) filter (where status = 'confirmed') as confirmados,
		       to_char(min(starts_at), 'HH24:MI') as primeira
		from appointments
		where starts_at >= ${`${dia}T00:00:00Z`}::timestamptz
		  and starts_at < ${`${dia}T00:00:00Z`}::timestamptz + interval '1 day'
		  and status not in ('cancelled', 'rescheduled')
	`.execute(tx);

	const total = Number(rows[0]?.total ?? 0);
	if (total === 0) return { texto: "Nenhum horário marcado para hoje.", conta: null };

	return {
		texto: `${total} ${total === 1 ? "pessoa marcada" : "pessoas marcadas"} para hoje.`,
		conta: `${rows[0]?.confirmados} ${
			Number(rows[0]?.confirmados) === 1 ? "confirmada" : "confirmadas"
		}, a primeira às ${rows[0]?.primeira}`,
	};
}

/**
 * Quanto uma cliente já gastou.
 *
 * Busca por nome, e devolve a ambiguidade em vez de escolher. Duas Marinas na
 * base e o atalho escolhendo uma é o jeito mais rápido de a clínica passar a
 * desconfiar de tudo que ele responde.
 */
export async function gastoDaCliente(tx: TenantTx, nome: string): Promise<RespostaDoAtalho> {
	const { rows } = await sql<{ id: string; name: string }>`
		select id, name from clients
		where name ilike ${`%${nome}%`} and anonymized_at is null
		limit 5
	`.execute(tx);

	if (rows.length === 0) return { texto: `Não achei ninguém com "${nome}".`, conta: null };
	if (rows.length > 1) {
		return {
			texto: `Achei ${rows.length} pessoas com "${nome}": ${rows.map((r) => r.name).join(", ")}.`,
			conta: "Diga o nome completo.",
		};
	}

	const cliente = rows[0] as { id: string; name: string };
	const { rows: soma } = await sql<{ total: string; n: string; ultima: string | null }>`
		select coalesce(sum(net_cents), 0) as total, count(*) as n,
		       to_char(max(sold_at), 'DD/MM/YYYY') as ultima
		from sales_revenue where client_id = ${cliente.id}
	`.execute(tx);

	const total = Number(soma[0]?.total ?? 0);
	const n = Number(soma[0]?.n ?? 0);

	if (n === 0) return { texto: `${cliente.name} ainda não comprou nada.`, conta: null };

	return {
		texto: `${cliente.name} já gastou ${reais(total)}.`,
		conta: `${n} ${n === 1 ? "compra" : "compras"}, a última em ${soma[0]?.ultima}`,
	};
}

// ── a remarcação, em dois tempos ──────────────────────────────────────

export interface PropostaDeRemarcacao {
	appointmentId: string;
	cliente: string;
	servico: string;
	de: Date;
	para: Date;
	/** A frase que a tela mostra antes do botão de confirmar. */
	frase: string;
}

export type ResultadoDaProposta =
	| { ok: true; proposta: PropostaDeRemarcacao }
	| { ok: false; motivo: string };

/**
 * Monta o que **seria** feito. Não escreve nada.
 *
 * O critério da tarefa vive nesta assinatura: a função que propõe e a função
 * que aplica são duas, e a que propõe não tem `insert` nem `update`. Uma função
 * só com um parâmetro `confirmar` seria o parâmetro que alguém passa `true` por
 * engano numa refatoração.
 */
export async function proporRemarcacao(
	tx: TenantTx,
	p: { nome: string; dia: string; agora: Date },
): Promise<ResultadoDaProposta> {
	const { rows: clientes } = await sql<{ id: string; name: string }>`
		select id, name from clients
		where name ilike ${`%${p.nome}%`} and anonymized_at is null
		limit 5
	`.execute(tx);

	if (clientes.length === 0) return { ok: false, motivo: `Não achei ninguém com "${p.nome}".` };
	if (clientes.length > 1) {
		return {
			ok: false,
			motivo: `Achei mais de uma: ${clientes.map((c) => c.name).join(", ")}. Diga o nome completo.`,
		};
	}

	const cliente = clientes[0] as { id: string; name: string };

	/**
	 * O **próximo** horário dela, e só ele. Remarcar "o horário da Marina"
	 * quando ela tem três marcados é uma pergunta, não uma suposição — e a
	 * suposição errada mexe na agenda de outra pessoa.
	 */
	const { rows: agendas } = await sql<{
		id: string;
		starts_at: Date;
		ends_at: Date;
		servico: string;
	}>`
		select a.id, a.starts_at, a.ends_at, s.name as servico
		from appointments a
		join services s on s.id = a.service_id
		where a.client_id = ${cliente.id}
		  and a.starts_at >= ${p.agora}
		  and a.status not in ('cancelled', 'rescheduled')
		order by a.starts_at
		limit 2
	`.execute(tx);

	if (agendas.length === 0) {
		return { ok: false, motivo: `${cliente.name} não tem horário marcado daqui para a frente.` };
	}
	if (agendas.length > 1) {
		return {
			ok: false,
			motivo: `${cliente.name} tem mais de um horário marcado. Remarque pela Agenda.`,
		};
	}

	const atual = agendas[0] as { id: string; starts_at: Date; ends_at: Date; servico: string };
	const de = new Date(atual.starts_at);

	/** Mesma hora, outro dia. Mudar a hora junto seria adivinhar duas coisas. */
	const para = new Date(`${p.dia}T${de.toISOString().slice(11, 19)}Z`);

	return {
		ok: true,
		proposta: {
			appointmentId: atual.id,
			cliente: cliente.name,
			servico: atual.servico,
			de,
			para,
			frase:
				`Mover ${cliente.name} — ${atual.servico} — de ` +
				`${formatar(de)} para ${formatar(para)}, no mesmo horário?`,
		},
	};

	function formatar(d: Date): string {
		return d.toLocaleString("pt-BR", {
			timeZone: "UTC",
			day: "2-digit",
			month: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		});
	}
}

export type ResultadoDaRemarcacao = { ok: true; para: Date } | { ok: false; motivo: string };

/**
 * Aplica a remarcação já confirmada.
 *
 * Recebe o `de` que a proposta mostrou e confere contra o banco: se o horário
 * mudou entre a proposta e o clique, ela recusa. Sem isso, duas pessoas mexendo
 * na agenda ao mesmo tempo fazem a segunda mover um horário que já não é o que
 * ela viu.
 */
export async function aplicarRemarcacao(
	tx: TenantTx,
	r: { appointmentId: string; deEsperado: Date; para: Date },
): Promise<ResultadoDaRemarcacao> {
	const { rows } = await sql<{ starts_at: Date; ends_at: Date }>`
		select starts_at, ends_at from appointments
		where id = ${r.appointmentId} and status not in ('cancelled', 'rescheduled')
		for update
	`.execute(tx);

	const atual = rows[0];
	if (!atual) return { ok: false, motivo: "Esse horário não existe mais." };

	if (new Date(atual.starts_at).getTime() !== r.deEsperado.getTime()) {
		return { ok: false, motivo: "O horário mudou desde a proposta. Confira na Agenda." };
	}

	const duracao = new Date(atual.ends_at).getTime() - new Date(atual.starts_at).getTime();
	const fim = new Date(r.para.getTime() + duracao);

	try {
		await sql`
			update appointments set starts_at = ${r.para}, ends_at = ${fim}
			where id = ${r.appointmentId}
		`.execute(tx);
	} catch {
		/**
		 * A restrição de sobreposição do banco é a autoridade sobre agenda dupla.
		 * Conferir antes seria uma segunda régua, e duas réguas divergem.
		 */
		return { ok: false, motivo: "A profissional já tem outro atendimento nesse horário." };
	}

	return { ok: true, para: r.para };
}
