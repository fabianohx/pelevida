import { TODOS_OS_MARCADORES } from "../atendimento/anonimizar";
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
	| "no_action_claim"
	| "no_placeholder"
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

/**
 * Os marcadores que as máscaras deixam no lugar do dado.
 *
 * **Derivado da lista, não reescrito.** Fechado de propósito — e não um
 * `\[.+\]` genérico: colchete aparece em texto legítimo, e uma regra gulosa
 * bloquearia mensagem boa, que é o defeito pior porque some em silêncio. Mas
 * fechado **à mão** significaria um marcador novo passando batido, e o sintoma
 * seria a cliente lendo o marcador em vez da informação.
 */
const MARCADOR_NA_RESPOSTA = new RegExp(
	TODOS_OS_MARCADORES.map((m) => m.replace(/[[\]]/g, "\\$&")).join("|"),
	"i",
);

/**
 * O sistema dizendo que fez alguma coisa.
 *
 * Nasceu no atendimento, onde o agente não tem capacidade nenhuma e um "já
 * agendei" é falso no instante em que é escrito. Mora aqui porque vale igual
 * para o motor noturno: ele também compõe com um modelo que não marca nada, e
 * uma mensagem de madrugada dizendo "deixei seu horário reservado" custaria a
 * mesma cadeira vazia na manhã seguinte — só que descoberta mais tarde.
 */
const ACAO_FALSA =
	/\b(agendei|marquei|reservei|confirmei|remarquei|cancelei|registrei|enviei|acabei de (agendar|marcar|enviar)|deixei (agendad|marcad)\w*|j[áa] (est[áa]|ficou) (agendad|marcad|confirmad|reservad)\w*)/i;

/**
 * As regras que julgam **só o texto**.
 *
 * Estão separadas porque o atendimento reusa exatamente estas seis. Quem
 * responde a quem escreveu primeiro não passa por consentimento, por horário de
 * silêncio nem por duplicata — mas passa pela promessa de resultado, pelo preço
 * e pelo dado pessoal do mesmo jeito, e pelas mesmas expressões. Duas listas
 * divergem, e a que diverge é sempre a que ninguém está lendo.
 */
const CONTEUDO = {
	empty_body: (corpo: string) =>
		corpo.trim() === "" ? bloqueia("empty_body", "A mensagem está vazia.") : passa("empty_body"),

	sensitive_topic: (corpo: string) =>
		contemTermoSensivel(corpo)
			? bloqueia(
					"sensitive_topic",
					"A mensagem cita um tratamento que não deve aparecer na tela de bloqueio.",
				)
			: passa("sensitive_topic"),

	no_promised_result: (corpo: string) =>
		PROMESSA.test(corpo)
			? bloqueia(
					"no_promised_result",
					"A mensagem promete resultado. A Resolução CFM 2.336/2023 não permite.",
				)
			: passa("no_promised_result"),

	no_price_claim: (corpo: string) =>
		PRECO.test(corpo)
			? bloqueia("no_price_claim", "Preço em mensagem automática vira promessa de preço.")
			: passa("no_price_claim"),

	no_action_claim: (corpo: string) =>
		ACAO_FALSA.test(corpo)
			? bloqueia(
					"no_action_claim",
					"A mensagem afirma ter agendado, marcado ou enviado algo. O sistema não faz nada disso.",
				)
			: passa("no_action_claim"),

	no_personal_data: (corpo: string) =>
		contemDadoPessoalObvio(corpo)
			? bloqueia("no_personal_data", "A mensagem contém CPF, telefone ou data de nascimento.")
			: passa("no_personal_data"),

	/**
	 * Marcador de exemplo que escapou para a resposta.
	 *
	 * Os exemplos de estilo entram no prompt com horário, endereço e valor
	 * trocados por `[endereço]` e companhia — a forma sem o fato. Um modelo que
	 * copia bem demais copia o marcador junto, e a cliente recebe "Estamos na
	 * [endereço]". Não é invenção nem vazamento: é pior de ler que os dois, e
	 * denuncia o robô numa frase.
	 *
	 * Apareceu na primeira rodada da comparação de motores, no modelo barato, e
	 * é o tipo de defeito que nenhum teste com texto escrito à mão produziria.
	 */
	no_placeholder: (corpo: string) =>
		MARCADOR_NA_RESPOSTA.test(corpo)
			? bloqueia(
					"no_placeholder",
					"A mensagem tem um marcador de exemplo, como [endereço], no lugar da informação.",
				)
			: passa("no_placeholder"),

	too_long: (corpo: string) =>
		corpo.length > MAX_CHARS
			? bloqueia("too_long", `A mensagem tem ${corpo.length} caracteres; o limite é ${MAX_CHARS}.`)
			: passa("too_long"),
} as const satisfies Record<string, (corpo: string) => ResultadoDaRegra>;

/**
 * As seis, sobre um texto qualquer.
 *
 * É por aqui que o atendimento entra. Devolve **todas**, passem ou não, pelo
 * mesmo motivo de `avaliarMensagem`: um log que para no primeiro problema
 * esconde os outros.
 */
export function regrasDeConteudo(corpo: string): ResultadoDaRegra[] {
	return Object.values(CONTEUDO).map((r) => r(corpo));
}

/**
 * A ordem é a original, e a intercalação é o preço de não ter duas listas.
 *
 * Regra de contexto e regra de conteúdo se alternam porque foi assim que elas
 * nasceram, e mudar a ordem mudaria o que a auditoria de uma noite antiga
 * significa quando comparada com a de hoje.
 */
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

	(c) => CONTEUDO.empty_body(c.corpo),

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

	(c) => CONTEUDO.sensitive_topic(c.corpo),
	(c) => CONTEUDO.no_promised_result(c.corpo),
	(c) => CONTEUDO.no_price_claim(c.corpo),
	(c) => CONTEUDO.no_action_claim(c.corpo),
	(c) => CONTEUDO.no_personal_data(c.corpo),
	(c) => CONTEUDO.no_placeholder(c.corpo),
	(c) => CONTEUDO.too_long(c.corpo),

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
 * Roda as catorze regras.
 *
 * **Todas**, sempre, mesmo depois da primeira falha: o veredicto de cada uma é
 * gravado, e um log que para no primeiro erro esconde os outros três. O
 * veredicto final é o mais severo — bloqueio ganha de redirecionamento, que
 * ganha de adiamento.
 */
/**
 * As regras que julgam **sem olhar o texto**.
 *
 * Cinco das treze. Todas dizem respeito a quem é a cliente, a que horas é, ou a
 * o que já foi mandado — nenhuma precisa da mensagem existir para saber a
 * resposta.
 *
 * `money_needs_human` fica de fora de propósito, mesmo sendo do mesmo tipo: ela
 * devolve `reroute`, e redirecionar não dispensa a mensagem. O card do Radar
 * precisa do texto.
 */
export const SEM_TEXTO: ReadonlySet<CodigoDaRegra> = new Set([
	"opted_out",
	"no_consent",
	"quiet_hours",
	"duplicate_recent",
	"no_before_after_commercial",
]);

/**
 * O que já dá para bloquear antes de escrever a mensagem.
 *
 * Compor custa uma chamada de modelo. Numa base recém-importada, onde quase
 * ninguém tem consentimento registrado, a varredura escrevia trezentas
 * mensagens por noite para bloquear as trezentas — mais de cinco minutos e
 * dinheiro real, todo dia, para produzir nada.
 *
 * **Isto não é um bypass, e a regra 4 continua inteira.** O pré-filtro só sabe
 * dizer "não"; quem passa por ele enfrenta as catorze regras depois de composta,
 * do mesmo jeito. Não existe caminho por onde uma mensagem chegue ao envio
 * tendo passado só por aqui.
 *
 * O veredicto devolvido lista **apenas as regras que de fato rodaram**. Alegar
 * que as outras sete passaram seria uma auditoria que mente sobre si mesma.
 */
export function avaliarAntesDeCompor(
	c: Omit<ContextoDaMensagem, "corpo">,
): VeredictoDoGuardaCorpo | null {
	/**
	 * O corpo vazio é o que ainda não existe. As regras que o leem também rodam
	 * — não dá para não rodá-las sem reescrever a lista — e o resultado delas é
	 * descartado pelo filtro logo abaixo, porque julgar texto inexistente é
	 * julgar nada.
	 */
	const regras = REGRAS.map((r) => r({ ...c, corpo: "" })).filter((r) => SEM_TEXTO.has(r.regra));
	const problemas = regras.filter((r) => r.veredicto !== "pass");

	const pior = maisSevero(problemas);
	/**
	 * Só bloqueio e adiamento saem daqui. Nenhuma regra de `SEM_TEXTO` devolve
	 * `reroute` hoje — o teste que fixa o conjunto é quem garante isso — e esta
	 * linha é o que acontece se um dia uma devolver: ela é ignorada, e a
	 * mensagem é composta, em vez de um card do Radar nascer sem texto.
	 */
	if (pior === null || (pior.veredicto !== "block" && pior.veredicto !== "defer")) return null;

	return { veredicto: pior.veredicto, regras, problemas, motivo: pior.motivo };
}

function maisSevero(problemas: readonly ResultadoDaRegra[]): ResultadoDaRegra | null {
	const severidade: Record<Veredicto, number> = { block: 3, reroute: 2, defer: 1, pass: 0 };
	return problemas.reduce<ResultadoDaRegra | null>(
		(a, b) => (a === null || severidade[b.veredicto] > severidade[a.veredicto] ? b : a),
		null,
	);
}

export function avaliarMensagem(c: ContextoDaMensagem): VeredictoDoGuardaCorpo {
	const regras = REGRAS.map((r) => r(c));
	const problemas = regras.filter((r) => r.veredicto !== "pass");
	const pior = maisSevero(problemas);

	return {
		veredicto: pior?.veredicto ?? "pass",
		regras,
		problemas,
		motivo: pior?.motivo ?? "",
	};
}

/** Quantas regras existem. Um teste conta, para regra nova não entrar sem teste. */
export const QUANTIDADE_DE_REGRAS = REGRAS.length;

/**
 * Quanto tempo a mensagem fica parada antes de sair.
 *
 * Trinta segundos é a janela de arrependimento. "Enviar" é irreversível — a
 * mensagem chega no WhatsApp de uma pessoa — e ação irreversível sem volta é o
 * que produz a ligação de suporte que começa com "cliquei sem querer".
 *
 * Curta de propósito: mais que isso e o card fica num limbo em que a
 * recepcionista não sabe se já foi. Menos, e não dá tempo de perceber o erro.
 */
export const SEGUNDOS_PARA_DESFAZER = 30;

export interface Partida {
	/** Quando a mensagem pode sair. */
	quando: Date;
	/** `true` quando o horário empurrou para o dia seguinte. */
	adiada: boolean;
}

/**
 * Quando esta mensagem sai, decidido **na hora de aprovar**.
 *
 * O guarda-corpo julga o horário na varredura, às três da manhã. A aprovação
 * acontece quando a recepcionista abre a tela — que pode ser onze da noite. Sem
 * esta conta, aprovar às 23h enfileiraria uma mensagem para sair às 23h, e o
 * silêncio que a varredura respeitou seria furado pelo clique.
 *
 * O que sai daqui é o `send_after` da mensagem, e é ele que o remetente
 * obedece. A tela mostra o mesmo horário para a pessoa, porque "enviada" sem
 * dizer quando é a origem da pergunta "será que saiu?".
 */
export function quandoSai(agora: Date, fuso: string): Partida {
	const quando = new Date(agora.getTime() + SEGUNDOS_PARA_DESFAZER * 1000);
	const h = horaLocal(quando, fuso);

	if (h < SILENCIO_COMECA && h >= SILENCIO_TERMINA) return { quando, adiada: false };

	/**
	 * Anda de hora em hora até cair na janela permitida, em vez de calcular a
	 * meia-noite local. Fuso com meia hora de diferença e dia de mudança de
	 * horário fazem a conta direta errar por uma hora, e errar por uma hora aqui
	 * é mandar mensagem às sete da manhã.
	 */
	const proxima = new Date(quando);
	for (let i = 0; i < 24; i++) {
		proxima.setTime(proxima.getTime() + 3_600_000);
		if (horaLocal(proxima, fuso) === SILENCIO_TERMINA) {
			/** No topo da hora: sai às 8h em ponto, não às 8h47. */
			proxima.setMinutes(0, 0, 0);
			return { quando: proxima, adiada: true };
		}
	}
	return { quando, adiada: false };
}
