/**
 * O modelo de risco comportamental, portado de `scripts/risco_queda.py`.
 *
 * **Paridade primeiro; melhoria nunca no mesmo commit.** Cada divergência é
 * tratada como defeito do porte até prova em contrário — o protótipo rodou
 * sobre dois anos de dados reais e a clínica já confere os números dele.
 *
 * A régua central é a que o protótipo foi reescrito para ter: compara os
 * **dias em que a cliente esteve na clínica** nos últimos 90 dias contra os 90
 * anteriores. A régua antiga — intervalo mediano entre visitas — não funciona
 * para cliente de pacote intensivo: quem faz sessões em dias seguidos tem
 * mediana de 1 a 2 dias, e qualquer pausa normal vira alarme falso.
 */

/** Um dia de calendário, `YYYY-MM-DD`. */
export type DiaCivil = string;

export interface CompraDoHistorico {
	dia: DiaCivil;
	cents: number;
}

export interface HistoricoDaCliente {
	clientId: string;
	/** Dias distintos com atendimento realizado. */
	visitas: readonly DiaCivil[];
	/** Só as vendas que contam como receita. */
	compras: readonly CompraDoHistorico[];
	/** Contagem por situação de agendamento, no vocabulário do Belle. */
	situacoes: Readonly<Record<string, number>>;
}

/**
 * O perfil.
 *
 * `null` onde o protótipo produz `NaN`, e a diferença importa: `sem_vir` nulo
 * é "nunca veio", não "veio hoje". Traduzir para zero inverteria o sentido de
 * metade dos sinais.
 */
export interface PerfilComportamental {
	clientId: string;
	rec90: number;
	ant90: number;
	semVir: number | null;
	semComprar: number | null;
	valor12mCents: number;
	taxaFuro: number | null;
	cicloCompraDias: number | null;
	queda: number | null;
	valorEmRiscoCents: number | null;
}

// ── os limiares, iguais aos do protótipo ──────────────────────────────

/** Em centavos aqui; o protótipo trabalha em reais. */
export const MIN_VALOR_QUEDA_CENTS = 200_000;
export const MIN_VALOR_PARADA_CENTS = 500_000;
export const CORTE_QUEDA = -0.4;
export const MIN_DIAS_ANTES = 3;
export const PRESENTE_ATE_DIAS = 90;
export const MIN_DIAS_SEM_COMPRAR = 45;
export const JANELA_DIAS = 90;

/** As situações que entram no denominador da taxa de furo. */
const RESOLVIDAS = ["Atendido", "Desmarcado", "Cancelado", "Falhou"] as const;
const FUROS = ["Desmarcado", "Cancelado", "Falhou"] as const;

function diasEntre(de: DiaCivil, ate: DiaCivil): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / dia);
}

function recuar(dia: DiaCivil, dias: number): DiaCivil {
	const d = new Date(`${dia}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - dias);
	return d.toISOString().slice(0, 10);
}

/**
 * Dias distintos numa janela.
 *
 * O intervalo é **aberto embaixo e fechado em cima**, como o `>` e `<=` do
 * protótipo. Trocar por fechado dos dois lados contaria o dia da fronteira nas
 * duas janelas, e a comparação entre trimestres passaria a somar 181 dias.
 */
function diasNaJanela(
	visitas: readonly DiaCivil[],
	corte: DiaCivil,
	de: number,
	ate: number,
): number {
	const limiteInferior = recuar(corte, ate);
	const limiteSuperior = recuar(corte, de);
	return visitas.filter((d) => d > limiteInferior && d <= limiteSuperior).length;
}

/**
 * A mediana, como o `numpy` faz: em lista par, a média dos dois do meio.
 *
 * Pegar o de baixo — que é o que uma implementação ingênua faz — desloca o
 * ciclo de compra para menos, e o ciclo entra multiplicado por dois na régua
 * de parada. Meio dia de erro aqui vira um dia lá.
 */
export function mediana(valores: readonly number[]): number | null {
	if (valores.length === 0) return null;
	const ordenados = [...valores].sort((a, b) => a - b);
	const meio = Math.floor(ordenados.length / 2);
	return ordenados.length % 2 === 1
		? (ordenados[meio] as number)
		: ((ordenados[meio - 1] as number) + (ordenados[meio] as number)) / 2;
}

/** Quantas compras distintas são precisas para haver um ritmo. */
export const MIN_COMPRAS_PARA_CICLO = 3;

export function cicloDeCompra(compras: readonly CompraDoHistorico[]): number | null {
	const dias = [...new Set(compras.map((c) => c.dia))].sort();
	if (dias.length < MIN_COMPRAS_PARA_CICLO) return null;

	const intervalos: number[] = [];
	for (let i = 1; i < dias.length; i++) {
		intervalos.push(diasEntre(dias[i - 1] as DiaCivil, dias[i] as DiaCivil));
	}
	return mediana(intervalos);
}

export function montarPerfil(h: HistoricoDaCliente, corte: DiaCivil): PerfilComportamental {
	const rec90 = diasNaJanela(h.visitas, corte, 0, JANELA_DIAS);
	const ant90 = diasNaJanela(h.visitas, corte, JANELA_DIAS, 2 * JANELA_DIAS);

	const ultimaVisita = h.visitas.length === 0 ? null : ([...h.visitas].sort().pop() as DiaCivil);
	const ultimaCompra =
		h.compras.length === 0
			? null
			: ([...h.compras]
					.map((c) => c.dia)
					.sort()
					.pop() as DiaCivil);

	let agendou = 0;
	let furou = 0;
	for (const s of RESOLVIDAS) {
		const n = h.situacoes[s] ?? 0;
		agendou += n;
		if ((FUROS as readonly string[]).includes(s)) furou += n;
	}

	/**
	 * `queda` é nulo sem trimestre anterior. Não é zero: quem não tinha
	 * presença antes não caiu, e chamar isso de "estável" faria cliente nova
	 * entrar na conta de retenção.
	 */
	const queda = ant90 > 0 ? (rec90 - ant90) / ant90 : null;
	const valor12mCents = h.compras.reduce((s, c) => s + c.cents, 0);

	return {
		clientId: h.clientId,
		rec90,
		ant90,
		semVir: ultimaVisita === null ? null : diasEntre(ultimaVisita, corte),
		semComprar: ultimaCompra === null ? null : diasEntre(ultimaCompra, corte),
		valor12mCents,
		taxaFuro: agendou > 0 ? furou / agendou : null,
		cicloCompraDias: cicloDeCompra(h.compras),
		queda,
		/**
		 * Só a queda conta: `clip(upper=0)` do protótipo zera a subida. Cliente
		 * que aumentou a frequência não tem valor em risco.
		 */
		valorEmRiscoCents:
			queda === null ? null : Math.round(valor12mCents * Math.abs(Math.min(queda, 0))),
	};
}

// ── o veredicto ───────────────────────────────────────────────────────

export type Sinal = "" | "Sumindo" | "Não compra" | "Os dois";

export interface AvaliacaoDeRisco {
	clientId: string;
	perfil: PerfilComportamental;
	/**
	 * Parou de comprar: gastava bem, tinha ritmo, e o ritmo parou. É o sinal
	 * traiçoeiro — a agenda continua boa porque ela está queimando pacote.
	 */
	parouDeComprar: boolean;
	/** Sumindo: metade da presença que tinha no trimestre anterior. */
	emQueda: boolean;
	/** Quem sumiu há mais de noventa dias é reativação, não risco. */
	presente: boolean;
	emRisco: boolean;
	sinal: Sinal;
	explicacao: string;
}

export function avaliar(perfil: PerfilComportamental): AvaliacaoDeRisco {
	const parouDeComprar =
		perfil.valor12mCents >= MIN_VALOR_PARADA_CENTS &&
		perfil.cicloCompraDias !== null &&
		perfil.semComprar !== null &&
		perfil.semComprar >= 2 * perfil.cicloCompraDias &&
		perfil.semComprar >= MIN_DIAS_SEM_COMPRAR;

	const emQueda =
		perfil.ant90 >= MIN_DIAS_ANTES &&
		perfil.queda !== null &&
		perfil.queda <= CORTE_QUEDA &&
		perfil.valor12mCents >= MIN_VALOR_QUEDA_CENTS;

	/**
	 * `semVir` nulo é "nunca veio", e nunca veio não é presente. O protótipo
	 * chega no mesmo lugar porque comparação com `NaN` é falsa em pandas — aqui
	 * é explícito, porque implícito é o que some numa refatoração.
	 */
	const presente = perfil.semVir !== null && perfil.semVir <= PRESENTE_ATE_DIAS;

	const sinal: Sinal =
		parouDeComprar && emQueda
			? "Os dois"
			: parouDeComprar
				? "Não compra"
				: emQueda
					? "Sumindo"
					: "";

	return {
		clientId: perfil.clientId,
		perfil,
		parouDeComprar,
		emQueda,
		presente,
		emRisco: (parouDeComprar || emQueda) && presente,
		sinal,
		explicacao: explicar(perfil, parouDeComprar, emQueda, presente),
	};
}

/**
 * A conta, em português.
 *
 * `PRODUCT.md`: todo número mostra a conta. Um card que diz "em risco" sem
 * dizer por quê é um card que a recepção ignora na terceira vez.
 */
function explicar(
	p: PerfilComportamental,
	parou: boolean,
	queda: boolean,
	presente: boolean,
): string {
	const partes: string[] = [];

	if (queda) {
		const pct = Math.round(Math.abs(p.queda as number) * 100);
		partes.push(
			`Veio ${p.rec90} ${p.rec90 === 1 ? "dia" : "dias"} nos últimos 90, contra ${p.ant90} nos 90 anteriores — ${pct}% menos.`,
		);
	}
	if (parou) {
		partes.push(
			`${p.semComprar} dias sem comprar, e comprava a cada ${Math.round(
				p.cicloCompraDias as number,
			)}.`,
		);
	}
	if (partes.length === 0) return "Sem sinal.";

	if (!presente) {
		/**
		 * Quem sumiu recebe outra conversa. Dizer "em risco" para quem não vem
		 * há quatro meses é chamar de risco o que já aconteceu.
		 */
		partes.push(`Não vem há ${p.semVir} dias — é caso de reativação, não de risco.`);
	}
	return partes.join(" ");
}

/**
 * O lote da noite: quem está em risco, do maior valor para o menor.
 *
 * A ordem é por valor porque a fila tem cinco lugares (decisão 14) e a clínica
 * tem uma tarde. Ordenar por gravidade do sinal colocaria uma cliente de R$ 300
 * na frente de uma de R$ 8.000.
 */
export function loteDeRisco(perfis: readonly PerfilComportamental[]): AvaliacaoDeRisco[] {
	return perfis
		.map(avaliar)
		.filter((a) => a.emRisco)
		.sort((a, b) => b.perfil.valor12mCents - a.perfil.valor12mCents);
}
