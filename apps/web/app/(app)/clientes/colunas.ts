import type { ResumoDaCliente } from "@pelevia/core/browser";

/**
 * O catálogo de colunas, fora do componente.
 *
 * Fica aqui porque o servidor precisa dele para validar a preferência gravada:
 * uma coluna renomeada ou removida deixa no banco de preferências uma chave que
 * não existe mais, e a tela abriria com uma coluna fantasma escondida para
 * sempre. O servidor descarta o que não está nesta lista.
 */

export const COLUNAS = [
	{ id: "nome", rotulo: "Nome", fixa: true },
	{ id: "sinal", rotulo: "Sinal", fixa: false },
	{ id: "telefone", rotulo: "Telefone", fixa: false },
	{ id: "cpf", rotulo: "CPF", fixa: false },
	{ id: "contato", rotulo: "Contato", fixa: false },
	{ id: "visitas", rotulo: "Visitas", fixa: false },
	{ id: "ultimaVisita", rotulo: "Última visita", fixa: false },
	{ id: "gastoCents", rotulo: "Gasto total", fixa: false },
	{ id: "ticketCents", rotulo: "Ticket", fixa: false },
] as const satisfies ReadonlyArray<{
	id: keyof ResumoDaCliente | "sinal";
	rotulo: string;
	fixa: boolean;
}>;

export type IdDaColuna = (typeof COLUNAS)[number]["id"];

/** O que aparece numa clínica que nunca mexeu na tela. CPF fica escondido. */
export const VISIBILIDADE_PADRAO: Record<string, boolean> = { cpf: false };

export interface PreferenciaDaGrade {
	colunas: Record<string, boolean>;
	filtros: Array<{ id: string; value: unknown }>;
	ordem: Array<{ id: string; desc: boolean }>;
}

export const PREFERENCIA_PADRAO: PreferenciaDaGrade = {
	colunas: VISIBILIDADE_PADRAO,
	filtros: [],
	ordem: [],
};

export const CHAVE_DA_PREFERENCIA = "grade.clientes";

const IDS = new Set<string>(COLUNAS.map((c) => c.id));

/**
 * Aceita só o que ainda existe.
 *
 * Preferência é dado de meses atrás lido por código de hoje. Uma coluna que
 * saiu do catálogo, um filtro sobre ela, uma ordenação por ela — os três
 * quebram a tela de um jeito difícil de diagnosticar, porque só acontece com
 * quem mexeu nas colunas naquela versão.
 */
export function limparPreferencia(bruta: unknown): PreferenciaDaGrade {
	if (typeof bruta !== "object" || bruta === null) return PREFERENCIA_PADRAO;
	const p = bruta as Partial<PreferenciaDaGrade>;

	const colunas: Record<string, boolean> = {};
	for (const [id, visivel] of Object.entries(p.colunas ?? {})) {
		if (IDS.has(id) && typeof visivel === "boolean") colunas[id] = visivel;
	}
	/** Coluna fixa nunca fica escondida, nem por preferência antiga. */
	for (const c of COLUNAS) if (c.fixa) delete colunas[c.id];

	const filtros = (Array.isArray(p.filtros) ? p.filtros : []).filter(
		(f) => typeof f?.id === "string" && IDS.has(f.id),
	);
	const ordem = (Array.isArray(p.ordem) ? p.ordem : []).filter(
		(o) => typeof o?.id === "string" && IDS.has(o.id) && typeof o.desc === "boolean",
	);

	return { colunas, filtros, ordem };
}
