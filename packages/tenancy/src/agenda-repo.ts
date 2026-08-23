import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * As leituras da agenda.
 *
 * Ficam aqui, e não na página, porque `apps/` não importa `kysely` — nem como
 * tipo. A regra de lint proíbe, e ela está certa: no dia em que o app importa o
 * tipo, importar o valor fica a uma linha de distância. O app pede um dia; o
 * SQL é problema deste arquivo.
 */

export interface AtendimentoDoDia {
	id: string;
	startsAt: Date;
	endsAt: Date;
	cliente: string;
	servico: string;
	profissional: string;
	status: string;
}

export interface BloqueioDoDia {
	id: string;
	startsAt: Date;
	endsAt: Date;
	profissional: string;
}

export interface DiaDaAgenda {
	atendimentos: AtendimentoDoDia[];
	bloqueios: BloqueioDoDia[];
	/** Quantas pessoas estão na lista de espera, hoje. */
	naListaDeEspera: number;
}

export async function lerDiaDaAgenda(tx: TenantTx, inicio: Date, fim: Date): Promise<DiaDaAgenda> {
	const atendimentos = await sql<{
		id: string;
		starts_at: Date;
		ends_at: Date;
		cliente: string;
		servico: string;
		profissional: string;
		status: string;
	}>`
		select a.id, a.starts_at, a.ends_at,
		       c.name as cliente,
		       coalesce(s.display_name, s.name) as servico,
		       p.name as profissional,
		       a.status::text as status
		from appointments a
		join clients c on c.id = a.client_id
		join services s on s.id = a.service_id
		join professionals p on p.id = a.professional_id
		where a.starts_at >= ${inicio} and a.starts_at < ${fim}
		order by a.starts_at
	`.execute(tx);

	/**
	 * O título do bloqueio **não** é selecionado.
	 *
	 * Ele existe na tabela para o próprio profissional ver na tela dele, e sair
	 * daqui seria o primeiro passo para "consulta médica" na agenda pessoal de
	 * alguém aparecer numa tela de recepção.
	 */
	const bloqueios = await sql<{
		id: string;
		starts_at: Date;
		ends_at: Date;
		profissional: string;
	}>`
		select b.id, b.starts_at, b.ends_at, p.name as profissional
		from external_blocks b
		join professionals p on p.id = b.professional_id
		where b.starts_at >= ${inicio} and b.starts_at < ${fim}
		order by b.starts_at
	`.execute(tx);

	const espera = await sql<{ n: string }>`
		select count(*) as n from waitlist_entries where active
	`.execute(tx);

	return {
		atendimentos: atendimentos.rows.map((a) => ({
			id: a.id,
			startsAt: new Date(a.starts_at),
			endsAt: new Date(a.ends_at),
			cliente: a.cliente,
			servico: a.servico,
			profissional: a.profissional,
			status: a.status,
		})),
		bloqueios: bloqueios.rows.map((b) => ({
			id: b.id,
			startsAt: new Date(b.starts_at),
			endsAt: new Date(b.ends_at),
			profissional: b.profissional,
		})),
		naListaDeEspera: Number(espera.rows[0]?.n ?? 0),
	};
}

export interface ItemDaSemanaBruto {
	id: string;
	tipo: "atendimento" | "bloqueio" | "vaga";
	startsAt: Date;
	endsAt: Date;
	professionalId: string;
	rotulo: string;
}

export interface SemanaDaAgenda {
	itens: ItemDaSemanaBruto[];
	profissionais: Array<{ id: string; nome: string }>;
}

export async function lerSemanaDaAgenda(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
): Promise<SemanaDaAgenda> {
	const atendimentos = await sql<{
		id: string;
		starts_at: Date;
		ends_at: Date;
		professional_id: string;
		rotulo: string;
		status: string;
	}>`
		select a.id, a.starts_at, a.ends_at, a.professional_id,
		       c.name as rotulo, a.status::text as status
		from appointments a
		join clients c on c.id = a.client_id
		where a.starts_at >= ${inicio} and a.starts_at < ${fim}
		order by a.starts_at
	`.execute(tx);

	/**
	 * O bloqueio entra sem título — nem é selecionado. O rótulo na tela é
	 * genérico; a agenda pessoal de um profissional não é assunto da clínica.
	 */
	const bloqueios = await sql<{
		id: string;
		starts_at: Date;
		ends_at: Date;
		professional_id: string;
	}>`
		select b.id, b.starts_at, b.ends_at, b.professional_id
		from external_blocks b
		where b.starts_at >= ${inicio} and b.starts_at < ${fim}
	`.execute(tx);

	const profissionais = await sql<{ id: string; nome: string }>`
		select id, name as nome from professionals where active order by name
	`.execute(tx);

	return {
		itens: [
			...atendimentos.rows.map(
				(a): ItemDaSemanaBruto => ({
					id: a.id,
					tipo: a.status === "cancelled" ? "vaga" : "atendimento",
					startsAt: new Date(a.starts_at),
					endsAt: new Date(a.ends_at),
					professionalId: a.professional_id,
					rotulo: a.status === "cancelled" ? "Vaga aberta" : a.rotulo,
				}),
			),
			...bloqueios.rows.map(
				(b): ItemDaSemanaBruto => ({
					id: b.id,
					tipo: "bloqueio",
					startsAt: new Date(b.starts_at),
					endsAt: new Date(b.ends_at),
					professionalId: b.professional_id,
					rotulo: "Bloqueio",
				}),
			),
		],
		profissionais: profissionais.rows,
	};
}

/**
 * Ocupação por dia, para o mapa de calor do mês.
 *
 * Agrupa **no banco**, no fuso da clínica. Trazer todas as linhas do mês para
 * contar em JavaScript funcionaria hoje e pararia de funcionar numa clínica
 * cheia — e o agrupamento por data precisa do fuso, senão um atendimento das
 * 22h cai no dia seguinte.
 */
export async function lerOcupacaoDoMes(
	tx: TenantTx,
	inicio: Date,
	fim: Date,
	timeZone: string,
): Promise<Map<string, { atendimentos: number; vagas: number }>> {
	/**
	 * `no_show` **não** conta como atendimento, igual a `resumirDia`.
	 *
	 * As duas telas usam a mesma palavra; se contassem coisas diferentes, o mês
	 * diria 9 e o dia diria 8 para a mesma data — e quem visse os dois pararia
	 * de confiar em qualquer um.
	 */
	const { rows } = await sql<{ dia: string; atendimentos: string; vagas: string }>`
		select to_char(a.starts_at at time zone ${timeZone}, 'YYYY-MM-DD') as dia,
		       count(*) filter (where a.status not in ('cancelled','no_show')) as atendimentos,
		       count(*) filter (where a.status = 'cancelled') as vagas
		from appointments a
		where a.starts_at >= ${inicio} and a.starts_at < ${fim}
		group by 1
	`.execute(tx);

	return new Map(
		rows.map((r) => [r.dia, { atendimentos: Number(r.atendimentos), vagas: Number(r.vagas) }]),
	);
}
