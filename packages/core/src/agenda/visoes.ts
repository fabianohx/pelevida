import { dia, FUSO_PADRAO, hora } from "./booking";

/**
 * Semana e mês: o cálculo, sem DOM.
 *
 * ## Por que não Schedule-X aqui
 *
 * O stack escolheu Schedule-X para a agenda, e o critério da própria task diz
 * "totalmente reestilizado — nenhum padrão da biblioteca sobrevive". Isso é o
 * aviso: se nada do padrão sobrevive, o que resta é posicionamento e
 * arrastar-e-soltar. Posicionamento é `grid-row: span`, e arrastar não está em
 * critério nenhum — nem da 14, nem da 14b.
 *
 * O mês então nem é agenda: é **mapa de calor de ocupação**. Schedule-X desenha
 * evento na célula; o que se quer é intensidade. Seriam duas brigas em vez de
 * uma.
 *
 * A decisão é **adiar, não descartar**: quando remarcar arrastando entrar num
 * critério, a biblioteca passa a se pagar, e reconstruir arrastar-e-soltar à
 * mão seria pior. Registrado em `DECISOES.md`.
 */

/** A paleta de gráfico, em ordem fixa. Nunca ciclada. */
export const CORES_DE_PROFISSIONAL = [
	"chart-1",
	"chart-2",
	"chart-3",
	"chart-4",
	"chart-5",
] as const;
export type CorDeProfissional = (typeof CORES_DE_PROFISSIONAL)[number] | "outros";

export interface ProfissionalNaLegenda {
	id: string;
	nome: string;
	cor: CorDeProfissional;
	/** Iniciais, para a cor nunca ser o único portador de sentido. */
	sigla: string;
}

function sigla(nome: string): string {
	const partes = nome.trim().split(/\s+/).filter(Boolean);
	const a = partes[0]?.[0] ?? "?";
	const b = partes.length > 1 ? (partes.at(-1)?.[0] ?? "") : "";
	return (a + b).toUpperCase();
}

/**
 * Atribui cor por profissional, em ordem fixa de nome.
 *
 * Ordem por nome, e não por quantidade de atendimentos: **cor segue a
 * entidade, nunca o rank**. Se a cor seguisse volume, um filtro que remove uma
 * pessoa repintaria todas as outras, e a semana passada deixaria de ser
 * comparável com esta.
 *
 * Do sexto em diante, todos entram como "Outros" — a paleta tem cinco slots e
 * não se cicla.
 */
export function legendaDeProfissionais(
	profissionais: ReadonlyArray<{ id: string; nome: string }>,
): ProfissionalNaLegenda[] {
	const ordenados = [...profissionais].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
	return ordenados.map((p, i) => ({
		id: p.id,
		nome: p.nome,
		cor: (CORES_DE_PROFISSIONAL[i] ?? "outros") as CorDeProfissional,
		sigla: sigla(p.nome),
	}));
}

// ── semana ────────────────────────────────────────────────────────────

export interface ItemDaSemana {
	id: string;
	tipo: "atendimento" | "bloqueio" | "vaga";
	startsAt: Date;
	endsAt: Date;
	professionalId: string;
	rotulo: string;
}

export interface PosicaoNaGrade {
	item: ItemDaSemana;
	/** 0 = segunda … 6 = domingo. */
	coluna: number;
	/** Minutos desde o início da grade. */
	deslocamentoMin: number;
	duracaoMin: number;
}

export interface GradeDaSemana {
	/** Os sete dias, em ISO, começando na segunda. */
	dias: string[];
	/** Hora cheia em que a grade começa e termina, no fuso da clínica. */
	primeiraHora: number;
	ultimaHora: number;
	posicoes: PosicaoNaGrade[];
}

/** Segunda-feira da semana daquele dia, em ISO. */
export function segundaDaSemana(iso: string): string {
	const d = new Date(`${iso}T12:00:00Z`);
	const dow = (d.getUTCDay() + 6) % 7; // segunda = 0
	d.setUTCDate(d.getUTCDate() - dow);
	return d.toISOString().slice(0, 10);
}

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/** Folga de uma hora dos dois lados, para o primeiro e o último não colarem na borda. */
const FOLGA_HORAS = 1;
const PISO = 7;
const TETO = 21;

export function montarSemana(
	isoNaSemana: string,
	itens: readonly ItemDaSemana[],
	tz: string = FUSO_PADRAO,
): GradeDaSemana {
	const segunda = segundaDaSemana(isoNaSemana);
	const dias = Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
	const indice = new Map(dias.map((d, i) => [d, i]));

	const doPeriodo = itens.filter((i) => indice.has(dia(i.startsAt, tz)));

	const horas = doPeriodo.flatMap((i) => [
		Number(hora(i.startsAt, tz).slice(0, 2)),
		Math.ceil(
			Number(hora(i.endsAt, tz).slice(0, 2)) + (Number(hora(i.endsAt, tz).slice(3)) > 0 ? 1 : 0),
		),
	]);

	// Grade vazia mantém uma faixa útil, senão a semana some.
	const primeiraHora = Math.max(0, Math.min(PISO, ...horas.map((h) => h - FOLGA_HORAS)));
	const ultimaHora = Math.min(24, Math.max(TETO, ...horas.map((h) => h + FOLGA_HORAS)));

	const posicoes = doPeriodo
		.map((item): PosicaoNaGrade => {
			const coluna = indice.get(dia(item.startsAt, tz)) ?? 0;
			const minutosNoDia =
				Number(hora(item.startsAt, tz).slice(0, 2)) * 60 + Number(hora(item.startsAt, tz).slice(3));
			return {
				item,
				coluna,
				deslocamentoMin: minutosNoDia - primeiraHora * 60,
				duracaoMin: Math.max(
					15,
					Math.round((item.endsAt.getTime() - item.startsAt.getTime()) / 60000),
				),
			};
		})
		.sort((a, b) => a.coluna - b.coluna || a.deslocamentoMin - b.deslocamentoMin);

	return { dias, primeiraHora, ultimaHora, posicoes };
}

// ── mês ───────────────────────────────────────────────────────────────

export interface CelulaDoMes {
	iso: string;
	/** Fora do mês corrente: mostrada apagada, para a grade fechar. */
	doMes: boolean;
	atendimentos: number;
	vagas: number;
	/** 0 a 4. Zero é dia vazio; quatro é o dia mais cheio do mês. */
	intensidade: 0 | 1 | 2 | 3 | 4;
}

/**
 * O mês como mapa de calor de ocupação.
 *
 * A intensidade é **relativa ao próprio mês**, e não a um número fixo: uma
 * clínica com quatro atendimentos por dia e outra com quarenta precisam
 * enxergar o mesmo contraste. Escala absoluta faria a primeira ver um mês
 * inteiro claro e não distinguir nada.
 *
 * Dia claro é dia com buraco — é onde o Radar vai procurar quem chamar.
 */
export function montarMes(
	ano: number,
	mes: number,
	porDia: ReadonlyMap<string, { atendimentos: number; vagas: number }>,
): CelulaDoMes[] {
	const primeiro = new Date(Date.UTC(ano, mes - 1, 1));
	const inicioGrade = new Date(primeiro);
	inicioGrade.setUTCDate(1 - ((primeiro.getUTCDay() + 6) % 7));

	const maximo = Math.max(0, ...[...porDia.values()].map((v) => v.atendimentos));

	return Array.from({ length: 42 }, (_, i) => {
		const d = new Date(inicioGrade);
		d.setUTCDate(inicioGrade.getUTCDate() + i);
		const iso = d.toISOString().slice(0, 10);
		const dados = porDia.get(iso) ?? { atendimentos: 0, vagas: 0 };

		return {
			iso,
			doMes: d.getUTCMonth() === mes - 1,
			atendimentos: dados.atendimentos,
			vagas: dados.vagas,
			intensidade: intensidadeDe(dados.atendimentos, maximo),
		};
	});
}

function intensidadeDe(n: number, maximo: number): CelulaDoMes["intensidade"] {
	if (n === 0 || maximo === 0) return 0;
	const fracao = n / maximo;
	if (fracao <= 0.25) return 1;
	if (fracao <= 0.5) return 2;
	if (fracao <= 0.75) return 3;
	return 4;
}
