import { seSobrepoe } from "./booking";

/**
 * A lista de espera.
 *
 * Ela existe por causa de um número: a vaga que abre por cancelamento é
 * receita já perdida a menos que alguém a preencha **hoje**. Por isso o aviso
 * sai no momento do cancelamento, e não na varredura noturna — uma vaga das
 * 14h avisada às 3h da manhã seguinte não é uma vaga, é um relatório.
 */

export interface EntradaDaEspera {
	id: string;
	clientId: string;
	nome: string;
	/** Nulo = qualquer serviço. */
	serviceId: string | null;
	/** Nulo = qualquer profissional. */
	professionalId: string | null;
	/** Janela em que a pessoa aceita ser encaixada. Nulo = sem restrição. */
	earliest: Date | null;
	latest: Date | null;
	/**
	 * Quantos avisos já recebeu e quantos respondeu. É o que ordena a fila
	 * quando há dado; sem dado, é indefinido e a ordem cai na antiguidade.
	 */
	avisos: number;
	respostas: number;
	/** Tempo médio até responder, em minutos. Nulo enquanto não houver resposta. */
	minutosMedioAteResponder: number | null;
	criadaEm: Date;
}

export interface VagaAberta {
	startsAt: Date;
	endsAt: Date;
	serviceId: string;
	professionalId: string;
}

export type MotivoDeExclusao =
	| "servico_diferente"
	| "outro_profissional"
	| "fora_da_janela"
	| "ja_avisada";

export interface Candidata {
	entrada: EntradaDaEspera;
	/** Quanto maior, mais cedo é avisada. */
	pontuacao: number;
}

/**
 * Quem cabe nesta vaga.
 *
 * Preferência **nula é curinga**, e a diferença importa: quem escreveu "com a
 * Tainá" não quer ser chamada para a agenda de outra pessoa, e chamar assim
 * mesmo é o tipo de aviso que ensina a ignorar avisos.
 */
export function cabemNaVaga(
	fila: readonly EntradaDaEspera[],
	vaga: VagaAberta,
	jaAvisadas: ReadonlySet<string> = new Set(),
): EntradaDaEspera[] {
	return fila.filter((e) => {
		if (jaAvisadas.has(e.id)) return false;
		if (e.serviceId !== null && e.serviceId !== vaga.serviceId) return false;
		if (e.professionalId !== null && e.professionalId !== vaga.professionalId) return false;

		if (e.earliest || e.latest) {
			const janela = {
				startsAt: e.earliest ?? new Date(-8_640_000_000_000),
				endsAt: e.latest ?? new Date(8_640_000_000_000),
			};
			if (!seSobrepoe(janela, vaga)) return false;
		}
		return true;
	});
}

/**
 * A ordem em que a fila é chamada.
 *
 * **Por velocidade de resposta observada**, e não por ordem de chegada. A vaga
 * das 14h vale até as 14h; chamar primeiro quem historicamente responde em
 * quinze minutos é o que faz a diferença entre preencher e não preencher.
 *
 * Quem nunca foi avisada entra com prioridade **média**, não no fim. Ordenar
 * novatas por último cria uma fila em que quem nunca respondeu nunca é chamada,
 * e portanto nunca acumula histórico — a lista congela nos mesmos três nomes.
 */
export function ordenarPorVelocidade(candidatas: readonly EntradaDaEspera[]): Candidata[] {
	return [...candidatas]
		.map((entrada) => ({ entrada, pontuacao: pontuar(entrada) }))
		.sort(
			(a, b) =>
				b.pontuacao - a.pontuacao || a.entrada.criadaEm.getTime() - b.entrada.criadaEm.getTime(),
		);
}

/** Sem histórico, o valor neutro. Com histórico, taxa de resposta e rapidez. */
const PONTUACAO_NEUTRA = 0.5;

/**
 * A rapidez pesa mais que a taxa, e a diferença é deliberada.
 *
 * Com os pesos invertidos, quem sempre responde — mas em três horas — passava
 * na frente de quem responde dois terços das vezes em vinte minutos. Para uma
 * vaga que vale até as 14h, a segunda é melhor: a vaga expira, e resposta
 * garantida depois do horário não preenche nada.
 */
const PESO_TAXA = 0.4;
const PESO_RAPIDEZ = 0.6;

function pontuar(e: EntradaDaEspera): number {
	if (e.avisos === 0) return PONTUACAO_NEUTRA;

	const taxa = e.respostas / e.avisos;
	if (e.minutosMedioAteResponder === null) return taxa * PESO_TAXA;

	/**
	 * Meia hora é o horizonte útil: um aviso respondido em 20 minutos ainda
	 * preenche a vaga da tarde; um respondido em seis horas não.
	 */
	const rapidez = Math.max(0, 1 - e.minutosMedioAteResponder / 30);
	return taxa * PESO_TAXA + rapidez * PESO_RAPIDEZ;
}

/** Quantas pessoas avisar por vaga. */
export const AVISOS_POR_VAGA = 3;

export interface PlanoDeAviso {
	avisar: EntradaDaEspera[];
	/** Cabem na vaga mas ficam de fora desta leva. */
	naReserva: EntradaDaEspera[];
}

/**
 * Avisa três, não a fila inteira.
 *
 * Avisar todo mundo enche o WhatsApp de dez pessoas para uma vaga só, e nove
 * recebem "já foi preenchida" — o que ensina rápido a ignorar a clínica. Três
 * é o suficiente para haver chance real de resposta e pouco o bastante para a
 * decepção ser rara.
 */
export function planejarAvisos(
	fila: readonly EntradaDaEspera[],
	vaga: VagaAberta,
	jaAvisadas: ReadonlySet<string> = new Set(),
	quantas: number = AVISOS_POR_VAGA,
): PlanoDeAviso {
	const ordenadas = ordenarPorVelocidade(cabemNaVaga(fila, vaga, jaAvisadas)).map((c) => c.entrada);
	return { avisar: ordenadas.slice(0, quantas), naReserva: ordenadas.slice(quantas) };
}

// ── quem confirma primeiro leva ───────────────────────────────────────

export type ResultadoDaConfirmacao =
	| { aceita: true; mensagemParaEla: string }
	| { aceita: false; mensagemParaEla: string };

export interface EstadoDaVaga {
	/** Nulo = ninguém confirmou ainda. */
	confirmadaPor: string | null;
}

/**
 * A primeira confirmação leva a vaga; as outras recebem a notícia.
 *
 * A corrida é resolvida no banco (uma linha, `update ... where confirmada_por
 * is null`), e não aqui. Esta função decide **o que dizer** — e dizer alguma
 * coisa é obrigatório: silêncio depois de "quero sim" é como uma cliente
 * aparece na clínica achando que tem horário.
 */
export function responderConfirmacao(
	estado: EstadoDaVaga,
	entradaId: string,
): ResultadoDaConfirmacao {
	if (estado.confirmadaPor === null || estado.confirmadaPor === entradaId) {
		return {
			aceita: true,
			mensagemParaEla: "Perfeito, o horário é seu. Já está reservado — até lá!",
		};
	}
	return {
		aceita: false,
		mensagemParaEla:
			"Esse horário acabou de ser preenchido por outra pessoa. Você continua na lista, " +
			"e aviso assim que abrir outro.",
	};
}
