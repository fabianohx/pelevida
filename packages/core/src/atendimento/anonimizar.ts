import { BIRTHDATE_PATTERN, CPF_PATTERN, PHONE_PATTERN } from "../privacy/terms";

/**
 * Tirar a pessoa do texto antes de o texto virar exemplo.
 *
 * Uma conversa exportada do WhatsApp é a agenda da clínica em outro formato:
 * nome, telefone, o que a pessoa tratou. O que interessa dela é o **jeito de
 * falar** — e o jeito de falar sobrevive inteiro à troca de "Marina" por
 * "[cliente]".
 *
 * Isto roda **antes** de qualquer outra coisa: antes de classificar, antes de
 * gravar, antes de o texto encostar num prompt. O classificador de privacidade
 * do acervo marcaria a transcrição inteira como sensível — e estaria certo, se
 * ela chegasse crua nele. O caminho da transcrição é outro, e é este.
 *
 * Os padrões vêm de `privacy/terms.ts`, com a fonte reaproveitada em vez de
 * reescrita: duas listas de padrão divergem, e a que diverge é sempre a que
 * ninguém está lendo.
 */

/**
 * O que substitui cada coisa.
 *
 * Marcador legível, não `***`: quem revisa a prévia na tela precisa entender o
 * que sumiu dali. E o marcador ensina o modelo a esperar aquele formato, em vez
 * de ensinar que a atendente fala com asteriscos.
 */
export const MARCADORES_ANONIMOS = {
	telefone: "[telefone]",
	cpf: "[cpf]",
	email: "[email]",
	data: "[data]",
	cliente: "[cliente]",
} as const;

/** `g` porque uma mensagem pode ter dois telefones. A fonte continua sendo uma. */
function global(p: RegExp): RegExp {
	return new RegExp(p.source, "gi");
}

/**
 * Sem `g`, e isso importa.
 *
 * `RegExp.test` num padrão global carrega `lastIndex` entre chamadas e alterna
 * entre verdadeiro e falso para o mesmo texto. A versão global é criada na hora
 * da substituição, por `global()`; esta fica para as perguntas.
 */
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/i;

/**
 * As partes soltas de um nome — só valem para quem está falando ali.
 *
 * "Oi Marina, tudo bem?" é a forma mais comum de citar alguém numa conversa, e
 * pegá-la exige procurar o primeiro nome sozinho. Mas primeiro nome solto é
 * também a maior fonte de falso positivo que existe: **"Setor Bueno" virou
 * "Setor [cliente]"** na primeira conversa de verdade que passou por aqui,
 * porque alguma cliente do cadastro tem "Bueno" no sobrenome — e o agente
 * perdeu o endereço da clínica.
 *
 * Por isso a regra é de **onde o nome veio**, não do formato dele: quem está
 * falando na conversa é gente com certeza, e as partes do nome dessa pessoa
 * podem ser procuradas soltas. O cadastro é um universo de possibilidades, e
 * dele só se procura o nome inteiro.
 */
function partesDoInterlocutor(nomes: readonly string[]): string[] {
	const partes = new Set<string>();

	for (const nome of nomes) {
		for (const p of nome.trim().split(/\s+/).filter(Boolean)) {
			/** Preposição de nome composto não é nome. */
			if (p.length >= 3 && !LIGACOES.has(p.toLowerCase())) partes.add(p);
		}
	}

	return [...partes].sort((a, b) => b.length - a.length);
}

/**
 * Do cadastro, só o nome inteiro, e só com duas partes.
 *
 * "a Ana Souza também vem sábado" é o caso que nenhum padrão de telefone
 * alcança, e continua sendo pego. "Ana" sozinha, não — ela casaria com metade
 * das palavras de qualquer conversa.
 */
function nomesInteiros(nomes: readonly string[]): string[] {
	return nomes
		.map((n) => n.trim().replace(/\s+/g, " "))
		.filter((n) => n.split(" ").length >= 2)
		.sort((a, b) => b.length - a.length);
}

const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);

function escapar(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface QuemAnonimizar {
	/** Quem fala nesta conversa. As partes soltas do nome também são trocadas. */
	interlocutores?: readonly string[];
	/** O cadastro da clínica. Só o nome inteiro é procurado. */
	doCadastro?: readonly string[];
}

/**
 * Troca o que identifica alguém por marcadores.
 *
 * A distinção entre os dois grupos não é estilo: é o que separa pegar "Oi
 * Marina" de estragar "Setor Bueno". Veja `partesDoInterlocutor`.
 */
export function anonimizar(texto: string, quem: QuemAnonimizar = {}): string {
	let saida = texto;

	/**
	 * E-mail antes de telefone: um endereço com número dentro seria mordido pelo
	 * padrão de telefone no meio, e sobraria metade de um e-mail no exemplo.
	 */
	saida = saida.replace(global(EMAIL_PATTERN), MARCADORES_ANONIMOS.email);
	saida = saida.replace(global(CPF_PATTERN), MARCADORES_ANONIMOS.cpf);
	saida = saida.replace(global(BIRTHDATE_PATTERN), MARCADORES_ANONIMOS.data);
	saida = saida.replace(global(PHONE_PATTERN), MARCADORES_ANONIMOS.telefone);

	for (const nome of nomesInteiros(quem.doCadastro ?? [])) {
		saida = saida.replace(
			new RegExp(`\\b${escapar(nome).replace(/ /g, "\\s+")}\\b`, "gi"),
			MARCADORES_ANONIMOS.cliente,
		);
	}

	for (const parte of partesDoInterlocutor(quem.interlocutores ?? [])) {
		saida = saida.replace(new RegExp(`\\b${escapar(parte)}\\b`, "gi"), MARCADORES_ANONIMOS.cliente);
	}

	/** Dois marcadores colados viram um: "[cliente] [cliente] vem sábado". */
	return saida.replace(/(\[cliente\]\s*){2,}/g, `${MARCADORES_ANONIMOS.cliente} `).trim();
}

/**
 * Se ainda sobrou dado pessoal depois de anonimizar.
 *
 * Serve de trava final: um par que passe por aqui e ainda bata é um padrão que
 * não cobrimos, e ele é **descartado** em vez de guardado. O exemplo perdido não
 * custa nada; o guardado custa a conversa de alguém dentro de um prompt.
 */
export function aindaTemDadoPessoal(texto: string): boolean {
	return CPF_PATTERN.test(texto) || PHONE_PATTERN.test(texto) || EMAIL_PATTERN.test(texto);
}

/**
 * Os fatos da clínica que um exemplo carrega sem querer.
 *
 * Exemplo de estilo existe para ensinar **como** ela responde. Mas o modelo
 * copia o que vê — é o mesmo motivo pelo qual o formato de balões curtos é
 * preservado — e o que ele vê inclui o horário e o endereço que estavam na
 * conversa de origem.
 *
 * Foi assim que um agente com a Base de IA vazia respondeu "abrimos sábado das
 * 9h às 14h" e "estamos na Rua T-55, 930": ele não inventou nada, ele recitou o
 * exemplo. E um fato aprendido por exemplo é o pior tipo de fato — ninguém sabe
 * que ele está lá, ele não aparece em nenhuma tela de conteúdo, e quando a
 * clínica muda de endereço não há onde corrigi-lo.
 *
 * O marcador preserva o que interessa: `"Estamos na [endereço], tem
 * estacionamento na frente 🙂"` ensina a mesma cordialidade sem ensinar a rua.
 * Horário e endereço de verdade entram pelo acervo, que a clínica edita.
 */
export const MARCADORES_DE_FATO = {
	horario: "[horário]",
	endereco: "[endereço]",
	valor: "[valor]",
} as const;

/**
 * A faixa vem antes da hora solta: "das 9h às 14h" é um fato só, e trocar cada
 * ponta separadamente produziria "das [horário] às [horário]", que ensina o
 * modelo a escrever duas vezes o que é uma informação.
 */
const FAIXA_DE_HORARIO =
	/\b(?:das?\s+)?\d{1,2}\s?h(?:\d{2})?\s*(?:às|as|ate|até|-|a)\s*\d{1,2}\s?h(?:\d{2})?/gi;
const HORA_SOLTA = /\b\d{1,2}\s?h(?:\d{2})?\b/gi;

/**
 * Logradouro seguido do que vem até o fim da frase.
 *
 * Para no ponto ou na quebra de linha, e não na vírgula: um endereço brasileiro
 * atravessa vírgulas ("Rua T-55, 930, no Setor Bueno") e parar na primeira
 * deixaria o número e o bairro à mostra — que é justamente o que localiza.
 */
const LOGRADOURO =
	/\b(?:rua|av\.|avenida|alameda|travessa|pra[çc]a|rodovia|quadra|lote|setor|bairro)\b[^.\n!?]*/gi;

/** Dinheiro é sempre de uma pessoa; num exemplo, ele nem precisa aparecer. */
const VALOR = /\bR\$\s?\d[\d.,]*/gi;

/**
 * Tira da mensagem os fatos que envelhecem.
 *
 * Roda na composição do prompt, e não só na importação, porque exemplo já
 * gravado é exatamente o que precisa ser alcançado: a clínica que importou uma
 * conversa mês passado não vai reimportá-la para ganhar a proteção.
 */
/**
 * Os fatos que aparecem no texto, como eles foram escritos.
 *
 * `semFatosDaClinica` diz *que há* um fato; esta diz **qual é**. A diferença
 * importa para julgar: citar "das 8h às 13h" é invenção se ninguém escreveu
 * isso, e é o comportamento certo se está na Base de IA da clínica. Sem saber
 * qual fato foi citado, não há como comparar com a fonte — e um detector que
 * acusa a resposta certa é pior que nenhum.
 */
export function fatosCitados(texto: string): string[] {
	return [FAIXA_DE_HORARIO, HORA_SOLTA, LOGRADOURO, VALOR].flatMap((p) =>
		[...texto.matchAll(new RegExp(p.source, p.flags))].map((m) => m[0].trim()),
	);
}

export function semFatosDaClinica(texto: string): string {
	return texto
		.replace(VALOR, MARCADORES_DE_FATO.valor)
		.replace(LOGRADOURO, MARCADORES_DE_FATO.endereco)
		.replace(FAIXA_DE_HORARIO, MARCADORES_DE_FATO.horario)
		.replace(HORA_SOLTA, MARCADORES_DE_FATO.horario);
}

/**
 * Todos os marcadores, num lugar só.
 *
 * O guarda-corpo precisa recusar uma resposta que contenha qualquer um deles, e
 * escrevia os nomes à mão numa alternação de regex. Duas listas divergem, e a
 * que diverge é sempre a que ninguém está lendo — aqui o sintoma seria uma
 * cliente recebendo "Estamos na [endereço]" porque o marcador novo não estava
 * na cópia do outro arquivo.
 */
export const TODOS_OS_MARCADORES: readonly string[] = [
	...Object.values(MARCADORES_ANONIMOS),
	...Object.values(MARCADORES_DE_FATO),
];
