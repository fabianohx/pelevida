/**
 * O catálogo de planos e a aritmética da mensalidade.
 *
 * A margem invertida é a oferta: **crédito concedido acima da mensalidade** é
 * o caso normal, não erro. R$ 300 por mês que viram R$ 400 de crédito é o que
 * faz a cliente assinar. Uma validação exigindo o contrário recusaria o
 * produto.
 */

export interface Plano {
	id: string;
	nome: string;
	mensalidadeCents: number;
	creditoCents: number;
	validadeMeses: number;
	creditoAcumula: boolean;
	/** Nulo com acúmulo ligado = sem teto. */
	tetoDeAcumuloMeses: number | null;
	ativo: boolean;
}

export type MotivoDeRecusaDePlano =
	| "sem_nome"
	| "mensalidade_invalida"
	| "credito_invalido"
	| "validade_invalida"
	| "teto_sem_acumulo"
	| "teto_invalido";

export interface RecusaDePlano {
	motivo: MotivoDeRecusaDePlano;
	mensagem: string;
}

export type ResultadoDoPlano =
	| { ok: true; plano: Omit<Plano, "id"> }
	| { ok: false; recusas: RecusaDePlano[] };

export interface PedidoDePlano {
	nome: string;
	mensalidadeCents: number;
	creditoCents: number;
	validadeMeses: number;
	creditoAcumula: boolean;
	tetoDeAcumuloMeses: number | null;
	ativo: boolean;
}

export function validarPlano(p: PedidoDePlano): ResultadoDoPlano {
	const recusas: RecusaDePlano[] = [];

	if (p.nome.trim() === "") {
		recusas.push({ motivo: "sem_nome", mensagem: "O plano precisa de um nome." });
	}
	if (!Number.isInteger(p.mensalidadeCents) || p.mensalidadeCents <= 0) {
		recusas.push({
			motivo: "mensalidade_invalida",
			mensagem: "A mensalidade precisa ser maior que zero.",
		});
	}
	/**
	 * **Não há checagem de `credito >= mensalidade`.** Crédito acima da
	 * mensalidade é o caso normal — é a margem que faz o plano valer a pena.
	 * Só se recusa crédito zero ou negativo, que não é plano nenhum.
	 */
	if (!Number.isInteger(p.creditoCents) || p.creditoCents <= 0) {
		recusas.push({
			motivo: "credito_invalido",
			mensagem: "O crédito por ciclo precisa ser maior que zero.",
		});
	}
	if (!Number.isInteger(p.validadeMeses) || p.validadeMeses < 1) {
		recusas.push({
			motivo: "validade_invalida",
			mensagem: "A validade precisa ser de pelo menos um mês.",
		});
	}
	if (p.tetoDeAcumuloMeses !== null) {
		if (!p.creditoAcumula) {
			/** Teto de acúmulo sem acúmulo é campo preenchido que não faz nada. */
			recusas.push({
				motivo: "teto_sem_acumulo",
				mensagem: "Teto de acúmulo só faz sentido com o acúmulo ligado.",
			});
		} else if (!Number.isInteger(p.tetoDeAcumuloMeses) || p.tetoDeAcumuloMeses < 1) {
			recusas.push({
				motivo: "teto_invalido",
				mensagem: "O teto precisa ser de pelo menos um mês.",
			});
		}
	}

	if (recusas.length > 0) return { ok: false, recusas };
	return { ok: true, plano: { ...p, nome: p.nome.trim() } };
}

/**
 * A frase da oferta, como a cliente ouve.
 *
 * Em reais primeiro e percentual depois, como manda o tom do produto — e
 * **nunca prometendo resultado**, só dizendo a aritmética.
 */
export function fraseDaOferta(p: Pick<Plano, "mensalidadeCents" | "creditoCents">): string {
	const emReais = (c: number) =>
		(c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

	if (p.creditoCents <= p.mensalidadeCents) {
		return `${emReais(p.mensalidadeCents)} por mês, ${emReais(p.creditoCents)} de crédito.`;
	}
	const margem = p.creditoCents - p.mensalidadeCents;
	const pct = Math.round((margem / p.mensalidadeCents) * 100);
	return `${emReais(p.mensalidadeCents)} por mês viram ${emReais(
		p.creditoCents,
	)} de crédito — ${emReais(margem)} a mais, ${pct}%.`;
}

// ── acúmulo ───────────────────────────────────────────────────────────

export interface CicloDeCredito {
	/** Saldo antes da concessão deste ciclo. */
	saldoAnteriorCents: number;
	plano: Pick<Plano, "creditoCents" | "creditoAcumula" | "tetoDeAcumuloMeses">;
}

export interface ConcessaoDeCiclo {
	concederCents: number;
	/** O que expira por estourar o teto, ou por não acumular. Negativo. */
	expirarCents: number;
	explicacao: string;
}

/**
 * O que acontece na virada do ciclo.
 *
 * Sem acúmulo, o saldo que sobrou expira: é a regra que a cliente aceitou, e
 * escondê-la faria o saldo sumir sem explicação. Com acúmulo e teto, expira só
 * o que passa do teto — e o teto é contado em **meses de crédito**, não em
 * reais, porque é assim que a clínica pensa a regra.
 */
export function virarCiclo(c: CicloDeCredito): ConcessaoDeCiclo {
	const emReais = (n: number) =>
		(n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

	if (!c.plano.creditoAcumula) {
		if (c.saldoAnteriorCents <= 0) {
			return {
				concederCents: c.plano.creditoCents,
				expirarCents: 0,
				explicacao: `Crédito do mês: ${emReais(c.plano.creditoCents)}.`,
			};
		}
		return {
			concederCents: c.plano.creditoCents,
			expirarCents: -c.saldoAnteriorCents,
			explicacao: `${emReais(
				c.saldoAnteriorCents,
			)} do mês passado expiraram — este plano não acumula. Crédito do mês: ${emReais(
				c.plano.creditoCents,
			)}.`,
		};
	}

	if (c.plano.tetoDeAcumuloMeses === null) {
		return {
			concederCents: c.plano.creditoCents,
			expirarCents: 0,
			explicacao: `Crédito do mês: ${emReais(c.plano.creditoCents)}. O saldo acumula sem teto.`,
		};
	}

	const teto = c.plano.tetoDeAcumuloMeses * c.plano.creditoCents;
	const depois = c.saldoAnteriorCents + c.plano.creditoCents;
	if (depois <= teto) {
		return {
			concederCents: c.plano.creditoCents,
			expirarCents: 0,
			explicacao: `Crédito do mês: ${emReais(c.plano.creditoCents)}. Saldo: ${emReais(depois)}.`,
		};
	}

	const excedente = depois - teto;
	return {
		concederCents: c.plano.creditoCents,
		expirarCents: -excedente,
		explicacao: `${emReais(excedente)} passaram do teto de ${emReais(teto)} e expiraram.`,
	};
}

// ── cobrança falhando ─────────────────────────────────────────────────

export type SituacaoDaMensalidade = "active" | "past_due" | "cancelled";

/**
 * Quantas falhas até a mensalidade virar `past_due`.
 *
 * Uma é cartão sem limite num dia ruim. Marcar `past_due` na primeira falha
 * derrubaria o desconto no caixa de quem só precisava trocar o cartão.
 */
export const FALHAS_ATE_INADIMPLENTE = 2;

export interface EstadoDeCobranca {
	status: SituacaoDaMensalidade;
	falhas: number;
}

export function aposFalha(
	e: EstadoDeCobranca,
	motivo: string,
): EstadoDeCobranca & { motivo: string } {
	if (e.status === "cancelled") return { ...e, motivo };
	const falhas = e.falhas + 1;
	return {
		status: falhas >= FALHAS_ATE_INADIMPLENTE ? "past_due" : e.status,
		falhas,
		motivo,
	};
}

/** Cobrança que passa zera o contador e reativa. Cancelada continua cancelada. */
export function aposCobranca(e: EstadoDeCobranca): EstadoDeCobranca {
	if (e.status === "cancelled") return e;
	return { status: "active", falhas: 0 };
}

/**
 * O texto da inadimplência, para a tela.
 *
 * **Nunca vira mensagem automática.** Dinheiro é um dos tipos travados para
 * sempre (regra 6): cobrar por robô é como se perde uma cliente que só
 * precisava trocar o cartão.
 */
export function fraseDaInadimplencia(e: EstadoDeCobranca, motivo: string | null): string {
	if (e.status !== "past_due") return "";
	const tentativas = `${e.falhas} ${e.falhas === 1 ? "tentativa" : "tentativas"} sem sucesso`;
	return motivo ? `${tentativas}: ${motivo}.` : `${tentativas}.`;
}
