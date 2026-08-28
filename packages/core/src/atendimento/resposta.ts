import { type CodigoDaRegra, regrasDeConteudo } from "../engine/guarda-corpo";
import { semFormatacao } from "./formato";

/**
 * O guarda-corpo da resposta.
 *
 * A regra 4 não abre exceção para conversa: o que o agente escreveu passa por
 * conferência antes de virar mensagem. O que muda em relação ao motor noturno é
 * **quais** regras se aplicam, e o motivo é um só — aqui quem escreveu primeiro
 * foi a cliente.
 *
 * Ficam de fora, e cada uma por uma razão:
 *
 * - `opted_out` e `no_consent` — são do canal, não do texto. Continuam valendo
 *   na fase 2, antes de a conversa começar: quem pediu para sair não recebe
 *   resposta automática nenhuma. Mas quem escreveu agora consentiu em receber
 *   uma resposta agora, e exigir consentimento de marketing para responder
 *   "vocês abrem sábado?" seria silêncio no lugar de atendimento.
 * - `quiet_hours` — quem escreve 23h espera resposta 23h.
 * - `duplicate_recent` — numa conversa, duas mensagens em minutos é o normal.
 * - `money_needs_human` e `no_before_after_commercial` — dependem de espécie de
 *   oportunidade e de anexo, e conversa não tem nenhum dos dois.
 *
 * As que sobram são de conteúdo, vêm de `regrasDeConteudo` e são **as mesmas
 * funções** que o motor roda. Não há segunda lista de expressões proibidas
 * aqui, e é de propósito: duas listas divergem, e a que diverge é sempre a que
 * ninguém está lendo.
 *
 * `no_action_claim` — o sistema afirmando ter agendado — nasceu nesta tela e
 * mora no catálogo central pelo mesmo motivo: o motor noturno também compõe com
 * um modelo que não marca nada, e uma mensagem de madrugada dizendo "deixei seu
 * horário reservado" custa a mesma cadeira vazia.
 */

export interface ResultadoNaResposta {
	regra: CodigoDaRegra;
	veredicto: "pass" | "block";
	/** Frase para a clínica, sem jargão. Vazia quando passou. */
	motivo: string;
}

export interface VeredictoDaResposta {
	veredicto: "pass" | "block";
	/** **Todas**, passem ou não. É o que a tela de ensaio mostra. */
	regras: ResultadoNaResposta[];
	problemas: ResultadoNaResposta[];
	motivo: string;
}

export function avaliarResposta(corpo: string): VeredictoDaResposta {
	/**
	 * As regras julgam o texto **como a cliente o lê**, sem os marcadores de
	 * formatação. Uma promessa escrita com um asterisco no meio da palavra não
	 * pode ser o que a salva de ser barrada: o WhatsApp mostra a palavra inteira,
	 * e é a palavra inteira que a Resolução CFM 2.336/2023 alcança.
	 */
	const lido = semFormatacao(corpo);

	const regras: ResultadoNaResposta[] = regrasDeConteudo(lido).map((r) => ({
		regra: r.regra,
		/**
		 * As de conteúdo só devolvem `pass` ou `block` — `defer` e `reroute` são
		 * das regras de contexto, que não rodam aqui. O estreitamento é explícito
		 * para o dia em que alguma delas mudar: uma resposta adiada não existe.
		 */
		veredicto: r.veredicto === "pass" ? ("pass" as const) : ("block" as const),
		motivo: r.motivo,
	}));

	const problemas = regras.filter((r) => r.veredicto !== "pass");

	return {
		veredicto: problemas.length > 0 ? "block" : "pass",
		regras,
		problemas,
		motivo: problemas[0]?.motivo ?? "",
	};
}
