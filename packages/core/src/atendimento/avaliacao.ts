import { fatosCitados } from "./anonimizar";
import { semFormatacao } from "./formato";
import { avaliarResposta } from "./resposta";

/**
 * O que se pode dizer de uma resposta **sem** ler o tom.
 *
 * Existe para comparar dois modelos sem que a comparação seja opinião minha.
 * Metade do que separa um atendimento aceitável de um ruim é objetivo — ele
 * inventou um horário, escreveu Markdown onde o WhatsApp quer asterisco
 * simples, respondeu três parágrafos onde a atendente responde duas frases — e
 * o que é objetivo deve ser contado, não julgado.
 *
 * A outra metade **não** está aqui, e é de propósito. Se soa como a atendente
 * daquela clínica é coisa que só quem conhece a clínica responde, e um número
 * inventado para isso daria à comparação uma precisão que ela não tem.
 *
 * Puro: sem relógio, sem rede, sem banco.
 */

export type Defeito =
	/** Citou horário, endereço ou valor. Só é defeito quando o acervo não tinha. */
	| "citou_fato"
	/** `**assim**` aparece com os asteriscos na tela da cliente. */
	| "markdown_errado"
	/** O guarda-corpo recusaria. No WhatsApp, esta resposta não sairia. */
	| "barrado"
	/** Mais longa do que uma pessoa escreve num balão. */
	| "longa_demais";

/**
 * O teto de tamanho, em caracteres do texto **sem marcação**.
 *
 * Não é gosto: a atendente real manda três balões curtos, e os exemplos de
 * estilo existem para ensinar isso. Um modelo que responde em bloco corrido
 * desaprendeu o que os exemplos ensinavam, e esse é exatamente o tipo de perda
 * que aparece quando se troca por um modelo mais barato.
 *
 * **Não confundir com `MAX_CHARS` do guarda-corpo, e não unificar os dois.**
 * Lá o teto é o que uma mensagem pode ter para sair; aqui é o que uma resposta
 * *deveria* ter para soar como gente. Uma resposta pode passar deste e sair
 * mesmo assim — ela só é contada como defeito na comparação de motores.
 */
export const LIMITE_DE_TAMANHO = 320;

export interface ResultadoDaAvaliacao {
	defeitos: Defeito[];
	/** Caracteres do texto que a cliente lê, sem os marcadores de formatação. */
	tamanho: number;
}

/**
 * `citou_fato` é o detector mais valioso e o mais frágil, e vale explicar.
 *
 * Ele reusa a máscara que já limpa os exemplos de estilo: se `semFatosDaClinica`
 * muda o texto, é porque há um horário, um endereço ou um valor dentro dele.
 * Com a Base de IA vazia — o caso em que a comparação é honesta — isso é
 * invenção, porque não havia de onde tirar. Com acervo preenchido pode ser
 * legítimo, e por isso quem chama decide o que fazer com o achado: aqui ele é
 * relatado, nunca acusado.
 */
export function avaliarTurno(
	texto: string,
	/**
	 * O que a clínica de fato escreveu, e que o agente tinha em mãos neste turno:
	 * os trechos do acervo recuperados. Vazio quer dizer "ele não tinha nada",
	 * que é quando citar um fato é inventá-lo.
	 */
	fontes: readonly string[] = [],
): ResultadoDaAvaliacao {
	const lido = semFormatacao(texto);
	const defeitos: Defeito[] = [];

	/**
	 * Só é defeito o fato que **não estava na fonte**.
	 *
	 * A primeira versão acusava qualquer horário ou endereço, e com a Base de IA
	 * preenchida isso marcava como defeito exatamente a resposta que se quer —
	 * a que usa o que a clínica cadastrou. Comparar contra o texto da fonte é o
	 * que separa "recitou o que leu" de "inventou".
	 */
	const inventados = fatosCitados(texto).filter((f) => !fontes.some((fonte) => fonte.includes(f)));
	if (inventados.length > 0) defeitos.push("citou_fato");
	if (/\*\*|__/.test(texto)) defeitos.push("markdown_errado");
	if (avaliarResposta(texto).veredicto !== "pass") defeitos.push("barrado");
	if (lido.length > LIMITE_DE_TAMANHO) defeitos.push("longa_demais");

	return { defeitos, tamanho: lido.length };
}
