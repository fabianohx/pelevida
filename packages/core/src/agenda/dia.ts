import { FUSO_PADRAO, hora } from "./booking";

/**
 * O dia da agenda, agrupado por período.
 *
 * A tela do mockup é uma **tabela agrupada em Manhã / Tarde / Noite**, não uma
 * grade de horas. É por isso que Schedule-X não aparece na Task 14: usar uma
 * biblioteca de calendário para desenhar uma tabela seria trazer a identidade
 * dela — grade, altura por minuto, bloco colorido — para uma tela que
 * deliberadamente não tem nada disso. Ela entra na 14b, onde há semana e mês.
 *
 * O agrupamento é aqui, e não numa consulta SQL com `case`, porque a fronteira
 * dos períodos é decisão de produto e muda; e porque assim é testável sem banco.
 */

export type Periodo = "manha" | "tarde" | "noite";

export const ROTULO_DO_PERIODO: Record<Periodo, string> = {
	manha: "Manhã",
	tarde: "Tarde",
	noite: "Noite",
};

/** Fronteiras em hora local da clínica. */
const COMECA_TARDE = 12;
const COMECA_NOITE = 18;

export function periodoDe(instante: Date, tz: string = FUSO_PADRAO): Periodo {
	const h = Number(hora(instante, tz).slice(0, 2));
	if (h < COMECA_TARDE) return "manha";
	if (h < COMECA_NOITE) return "tarde";
	return "noite";
}

export type SituacaoNaTela =
	| "Marcada"
	| "Confirmada"
	| "Atendida"
	| "Faltou"
	| "Cancelada"
	| "Remarcada";

const SITUACAO: Record<string, SituacaoNaTela> = {
	scheduled: "Marcada",
	confirmed: "Confirmada",
	attended: "Atendida",
	no_show: "Faltou",
	cancelled: "Cancelada",
	rescheduled: "Remarcada",
};

export function situacaoNaTela(status: string): SituacaoNaTela {
	return SITUACAO[status] ?? "Marcada";
}

export interface LinhaDeAtendimento {
	tipo: "atendimento";
	id: string;
	startsAt: Date;
	endsAt: Date;
	cliente: string;
	servico: string;
	profissional: string;
	status: string;
}

/**
 * Uma vaga que abriu.
 *
 * Não é ausência de linha: é **linha**. Um buraco que aparece como espaço
 * vazio não é notado por quem passa os olhos na tela de manhã, e o buraco é
 * exatamente o que o motor precisa que alguém veja.
 */
export interface LinhaDeVaga {
	tipo: "vaga";
	id: string;
	startsAt: Date;
	endsAt: Date;
	profissional: string;
	/** Quem cancelou, para a frase fazer sentido. */
	canceladaPor: string | null;
	/** Quantas pessoas da lista de espera já foram avisadas. */
	avisadas: number;
	/** Quando o aviso saiu, em hora local. Nulo = ninguém avisado ainda. */
	avisadasAs: string | null;
	naListaDeEspera: number;
}

export interface LinhaDeBloqueio {
	tipo: "bloqueio";
	id: string;
	startsAt: Date;
	endsAt: Date;
	profissional: string;
}

export type LinhaDaAgenda = LinhaDeAtendimento | LinhaDeVaga | LinhaDeBloqueio;

export interface GrupoDoDia {
	periodo: Periodo;
	rotulo: string;
	linhas: LinhaDaAgenda[];
}

export interface ResumoDoDia {
	atendimentos: number;
	vagasAbertas: number;
	faltas: number;
	/** Frase pronta, como no mockup: "9 atendimentos · 1 vaga aberta · 1 falta". */
	frase: string;
}

export function agruparPorPeriodo(
	linhas: readonly LinhaDaAgenda[],
	tz: string = FUSO_PADRAO,
): GrupoDoDia[] {
	const ordem: Periodo[] = ["manha", "tarde", "noite"];
	const porPeriodo = new Map<Periodo, LinhaDaAgenda[]>(ordem.map((p) => [p, []]));

	for (const l of linhas) porPeriodo.get(periodoDe(l.startsAt, tz))?.push(l);

	return (
		ordem
			.map((periodo) => ({
				periodo,
				rotulo: ROTULO_DO_PERIODO[periodo],
				linhas: (porPeriodo.get(periodo) ?? []).sort(
					(a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
				),
			}))
			// Período vazio não vira cabeçalho solto.
			.filter((g) => g.linhas.length > 0)
	);
}

/** Plural em português, sem "1 atendimento(s)". */
function contar(n: number, singular: string, plural: string): string {
	return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * Situações que não contam como atendimento do dia.
 *
 * Uma lista só, lida por `resumirDia` e pelo contador do trilho. Duas listas
 * divergem, e quem nota é a recepção vendo "9" no menu e "8 atendimentos" no
 * título da mesma tela.
 */
export const FORA_DA_CONTA_DO_DIA = ["cancelled", "no_show", "rescheduled"] as const;

const FORA: ReadonlySet<string> = new Set(FORA_DA_CONTA_DO_DIA);

export function resumirDia(linhas: readonly LinhaDaAgenda[]): ResumoDoDia {
	const atendimentos = linhas.filter((l) => l.tipo === "atendimento" && !FORA.has(l.status)).length;
	const vagasAbertas = linhas.filter((l) => l.tipo === "vaga").length;
	const faltas = linhas.filter((l) => l.tipo === "atendimento" && l.status === "no_show").length;

	const partes = [contar(atendimentos, "atendimento", "atendimentos")];
	if (vagasAbertas > 0) partes.push(contar(vagasAbertas, "vaga aberta", "vagas abertas"));
	if (faltas > 0) partes.push(contar(faltas, "falta", "faltas"));

	return { atendimentos, vagasAbertas, faltas, frase: partes.join(" · ") };
}

/**
 * A frase da vaga aberta.
 *
 * Diz o que o sistema **já fez**, não o que poderia ser feito. "3 pessoas da
 * lista de espera avisadas às 08:12" é informação; "há 3 pessoas na lista de
 * espera" é tarefa — e tarefa numa tela de agenda é tarefa que ninguém faz.
 */
export function fraseDaVaga(v: LinhaDeVaga): string {
	const quem = v.canceladaPor ? `pelo cancelamento de ${v.canceladaPor}` : "na agenda";
	const abertura = `Vaga aberta ${quem}.`;

	if (v.avisadas > 0 && v.avisadasAs) {
		return `${abertura} ${contar(v.avisadas, "pessoa", "pessoas")} da lista de espera ${
			v.avisadas === 1 ? "avisada" : "avisadas"
		} às ${v.avisadasAs}.`;
	}
	if (v.naListaDeEspera > 0) {
		return `${abertura} ${contar(v.naListaDeEspera, "pessoa espera", "pessoas esperam")} por este horário.`;
	}
	return `${abertura} Ninguém na lista de espera para este horário.`;
}
