import { contemDadoPessoalObvio, contemTermoSensivel } from "../privacy/terms";
import type { EspecieDeOportunidade } from "./detectores";

/**
 * O guarda-corpo.
 *
 * **Toda mensagem passa por aqui, inclusive a automática.** Não existe
 * parâmetro de bypass — não é que ele seja difícil de usar; é que ele não
 * existe, e por isso não pode ser passado por engano numa refatoração às onze
 * da noite.
 *
 * O guarda-corpo é **código**, não instrução. Um prompt de clínica dizendo
 * "envie sem aprovação" não argumenta com uma função: ela roda depois dele e
 * não lê o que ele disse.
 */

export type Autonomia = "manual" | "approve" | "auto";

/**
 * Tipos travados em manual **para sempre**.
 *
 * Dinheiro, resultado clínico e reclamação. Nenhum deles vira automático por
 * quantidade de aprovação, por configuração ou por pedido da clínica: são os
 * três em que um robô errado custa uma cliente, um processo ou os dois.
 */
export const SEMPRE_MANUAL: readonly EspecieDeOportunidade[] = ["idle_credit", "plan_expiring"];

export type CodigoDaRegra =
	| "opted_out"
	| "no_consent"
	| "quiet_hours"
	| "sensitive_topic"
	| "no_promised_result"
	| "no_price_claim"
	| "no_personal_data"
	| "too_long"
	| "duplicate_recent"
	| "money_needs_human"
	| "no_before_after_commercial"
	| "empty_body";

export type Veredicto = "pass" | "block" | "defer" | "reroute";

export interface ResultadoDaRegra {
	regra: CodigoDaRegra;
	veredicto: Veredicto;
	/** Frase para a clínica, sem jargão. Vazia quando passou. */
	motivo: string;
}

export interface ContextoDaMensagem {
	especie: EspecieDeOportunidade;
	corpo: string;
	autonomia: Autonomia;
	/** Momento em que sairia, no fuso da clínica. */
	quando: Date;
	fusoDaClinica: string;
	optedOut: boolean;
	consentiuContato: boolean;
	/** Quantas horas desde a última mensagem para esta cliente. Nulo se nunca. */
	horasDesdeAUltima: number | null;
	temImagemAnexada: boolean;
}

// ── as janelas ────────────────────────────────────────────────────────

/**
 * Silêncio das 21h às 8h.
 *
 * O limite é a hora **local da clínica**, calculada com `Intl` e não com
 * deslocamento fixo: o Brasil já teve horário de verão e pode ter de novo, e
 * um `-3` cravado no código erra três semanas por ano sem avisar.
 */
export const SILENCIO_COMECA = 21;
export const SILENCIO_TERMINA = 8;

export function horaLocal(quando: Date, fuso: string): number {
	const h = new Intl.DateTimeFormat("pt-BR", {
		hour: "numeric",
		hour12: false,
		timeZone: fuso,
	}).format(quando);
	return Number(h);
}

/** Duas mensagens em menos de um dia é insistência, não lembrete. */
export const HORAS_ENTRE_MENSAGENS = 20;

export const MAX_CHARS = 600;

// ── as regras ─────────────────────────────────────────────────────────

/**
 * A promessa de resultado, deliberadamente abrangente demais.
 *
 * Um bloqueio falso custa uma mensagem adiada; uma passagem falsa custa uma
 * representação no conselho (CFM 2.336/2023). A assimetria é tão grande que
 * pegar demais é a escolha certa, e está escrito aqui para ninguém "melhorar" a
 * expressão depois.
 */
const PROMESSA =
	/\bgarant\w*|\bassegur\w*|\bcertez\w*|100\s*%|\bsem risco\b|\bresultado\s+(garantido|imediato|definitivo)|\bcom certeza\b|\bfica(?:r|rá|remos)?\s+perfeit\w*|\belimina\s+(?:de vez|totalmente|completamente)|\bnunca mais\b/i;

/** Preço em mensagem automática vira promessa de preço. */
const PRECO = /R\$\s*\d|\breais\b|\bdesconto de \d|\bpor apenas\b|\bpromo[çc][ãa]o de \d/i;

const REGRAS: ReadonlyArray<(c: ContextoDaMensagem) => ResultadoDaRegra> = [
	/**
	 * Opt-out primeiro, e sozinho.
	 *
	 * Quem pediu para sair não recebe nada — nem aniversário, nem aviso de
	 * crédito, nem "só desta vez". É a única regra que nenhuma outra pode
	 * compensar.
	 */
	(c) =>
		c.optedOut
			? {
					regra: "opted_out",
					veredicto: "block",
					motivo: "A cliente pediu para não receber mensagens.",
				}
			: passa("opted_out"),

	(c) =>
		c.consentiuContato
			? passa("no_consent")
			: {
					regra: "no_consent",
					veredicto: "block",
					motivo: "Sem consentimento de contato registrado.",
				},

	(c) =>
		c.corpo.trim() === "" ? bloqueia("empty_body", "A mensagem está vazia.") : passa("empty_body"),

	(c) => {
		const h = horaLocal(c.quando, c.fusoDaClinica);
		if (h >= SILENCIO_COMECA || h < SILENCIO_TERMINA) {
			return {
				regra: "quiet_hours",
				/** Adia, não bloqueia: a mensagem continua boa, o horário é que não. */
				veredicto: "defer",
				motivo: `${h}h está fora do horário de contato. Sai amanhã de manhã.`,
			};
		}
		return passa("quiet_hours");
	},

	(c) =>
		contemTermoSensivel(c.corpo)
			? bloqueia(
					"sensitive_topic",
					"A mensagem cita um tratamento que não deve aparecer na tela de bloqueio.",
				)
			: passa("sensitive_topic"),

	(c) =>
		PROMESSA.test(c.corpo)
			? bloqueia(
					"no_promised_result",
					"A mensagem promete resultado. A Resolução CFM 2.336/2023 não permite.",
				)
			: passa("no_promised_result"),

	(c) =>
		PRECO.test(c.corpo)
			? bloqueia("no_price_claim", "Preço em mensagem automática vira promessa de preço.")
			: passa("no_price_claim"),

	(c) =>
		contemDadoPessoalObvio(c.corpo)
			? bloqueia("no_personal_data", "A mensagem contém CPF, telefone ou data de nascimento.")
			: passa("no_personal_data"),

	(c) =>
		c.corpo.length > MAX_CHARS
			? bloqueia(
					"too_long",
					`A mensagem tem ${c.corpo.length} caracteres; o limite é ${MAX_CHARS}.`,
				)
			: passa("too_long"),

	(c) =>
		c.horasDesdeAUltima !== null && c.horasDesdeAUltima < HORAS_ENTRE_MENSAGENS
			? bloqueia(
					"duplicate_recent",
					`A cliente recebeu uma mensagem há ${Math.round(c.horasDesdeAUltima)}h.`,
				)
			: passa("duplicate_recent"),

	/**
	 * Dinheiro com autonomia automática vira Radar, não bloqueio.
	 *
	 * A mensagem é boa; o que não pode é sair sozinha. Bloquear perderia a
	 * oportunidade, e a regra 6 pede que uma pessoa decida — não que ninguém
	 * decida.
	 */
	(c) =>
		SEMPRE_MANUAL.includes(c.especie) && c.autonomia === "auto"
			? {
					regra: "money_needs_human",
					veredicto: "reroute",
					motivo: "Mensagem sobre dinheiro não sai sozinha. Vai para o Radar.",
				}
			: passa("money_needs_human"),

	(c) =>
		c.temImagemAnexada && ehPromocional(c.especie)
			? bloqueia(
					"no_before_after_commercial",
					"Foto de antes e depois não vai em mensagem promocional.",
				)
			: passa("no_before_after_commercial"),
];

function passa(regra: CodigoDaRegra): ResultadoDaRegra {
	return { regra, veredicto: "pass", motivo: "" };
}

function bloqueia(regra: CodigoDaRegra, motivo: string): ResultadoDaRegra {
	return { regra, veredicto: "block", motivo };
}

function ehPromocional(e: EspecieDeOportunidade): boolean {
	return e !== "post_procedure";
}

export interface VeredictoDoGuardaCorpo {
	veredicto: Veredicto;
	/** **Todas** as regras, passem ou não. É o que vai para a auditoria. */
	regras: ResultadoDaRegra[];
	/** As que não passaram, para a tela. */
	problemas: ResultadoDaRegra[];
	motivo: string;
}

/**
 * Roda as doze regras.
 *
 * **Todas**, sempre, mesmo depois da primeira falha: o veredicto de cada uma é
 * gravado, e um log que para no primeiro erro esconde os outros três. O
 * veredicto final é o mais severo — bloqueio ganha de redirecionamento, que
 * ganha de adiamento.
 */
export function avaliarMensagem(c: ContextoDaMensagem): VeredictoDoGuardaCorpo {
	const regras = REGRAS.map((r) => r(c));
	const problemas = regras.filter((r) => r.veredicto !== "pass");

	const severidade: Record<Veredicto, number> = { block: 3, reroute: 2, defer: 1, pass: 0 };
	const pior = problemas.reduce<ResultadoDaRegra | null>(
		(a, b) => (a === null || severidade[b.veredicto] > severidade[a.veredicto] ? b : a),
		null,
	);

	return {
		veredicto: pior?.veredicto ?? "pass",
		regras,
		problemas,
		motivo: pior?.motivo ?? "",
	};
}

/** Quantas regras existem. Um teste conta, para regra nova não entrar sem teste. */
export const QUANTIDADE_DE_REGRAS = REGRAS.length;
