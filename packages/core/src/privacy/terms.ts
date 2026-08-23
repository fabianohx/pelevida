/**
 * A lista de termos sensíveis, uma vez só.
 *
 * Portada de `scripts/build_reativacao.py`, que continua sendo a referência.
 * Dois consumidores a leem: o classificador que roda **na ingestão do acervo**
 * (Task 12d) e o filtro que roda **antes de compor uma mensagem** (Task 32).
 *
 * Duas cópias divergiriam, e a que diverge é sempre a que ninguém está lendo —
 * por isso este módulo, e por isso o teste que compara a lista com o Python.
 *
 * A regra, nas palavras do protótipo:
 *
 * > tratamento ligado a medicamento, gordura, emagrecimento ou região íntima
 * > não é citado na mensagem. Vira "como você está". Mensagem de WhatsApp
 * > aparece na tela de bloqueio e pode ser lida por outra pessoa.
 *
 * Não é exigência legal. É a diferença entre uma clínica que respeita a cliente
 * e uma que a expõe na tela de bloqueio do celular dela.
 */

/** Prescrição, gordura/peso e região íntima. Comparados em CAIXA ALTA. */
export const SENSITIVE_TERMS = [
	"TIRZEPATIDA",
	"KEST",
	"GLP",
	"SEMAGLUTIDA",
	"EMAGRE",
	"GORDURA",
	"ENZIMA",
	"CELULITE",
	"INTIMO",
	"ÍNTIMO",
	"BUMBUM",
	"GLUTEO",
	"GLÚTEO",
	"LIPO",
	"CRIOMODELAGEM",
	"CRIOFREQUENCIA",
	"BIOIMPE",
	"BIOIMPÊ",
	"DETOX",
	"INJETAVEI",
	"METABOL",
	"ACELARADOR",
	"ACELERADOR",
	"MAGIC TOUCH",
	"OBESIDADE",
	"PESO",
] as const;

/**
 * Tecnicamente públicos, e inúteis como assunto de mensagem.
 *
 * "Lembrei do seu plano anual" não diz nada para quem recebe. A lista existe
 * para o compositor pular esses rótulos e procurar o próximo serviço da
 * cliente, não para bloquear.
 */
export const GENERIC_TERMS = [
	"PLANO",
	"SESSAO",
	"SESSÃO",
	"AVALIA",
	"RETOQUE",
	"DOSE",
	"POS ",
	"GRATIS",
] as const;

/** CPF com ou sem pontuação. */
export const CPF_PATTERN = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;

/** Celular ou fixo brasileiro, com ou sem DDD entre parênteses. */
export const PHONE_PATTERN = /(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/;

/** Data de nascimento em formato brasileiro. */
export const BIRTHDATE_PATTERN = /\b\d{2}\/\d{2}\/(19|20)\d{2}\b/;

export function contemTermoSensivel(texto: string): boolean {
	const alto = texto.toUpperCase();
	return SENSITIVE_TERMS.some((t) => alto.includes(t));
}

export function contemRotuloGenerico(texto: string): boolean {
	const alto = texto.toUpperCase();
	return GENERIC_TERMS.some((t) => alto.includes(t));
}

/** Qual termo bateu. Serve para explicar a classificação à clínica. */
export function termosSensiveisEm(texto: string): string[] {
	const alto = texto.toUpperCase();
	return SENSITIVE_TERMS.filter((t) => alto.includes(t));
}

export function contemDadoPessoalObvio(texto: string): boolean {
	return CPF_PATTERN.test(texto) || PHONE_PATTERN.test(texto) || BIRTHDATE_PATTERN.test(texto);
}
