/**
 * A formatação do WhatsApp, lida como estrutura.
 *
 * O WhatsApp não usa Markdown: negrito é `*um asterisco*`, itálico é
 * `_underline_`, riscado é `~til~` e monoespaçado é crase tripla. Um modelo
 * deixado à vontade escreve Markdown de verdade — dois asteriscos — e o
 * WhatsApp mostra os asteriscos, o que faz a clínica parecer desleixada na
 * frente da cliente. O preâmbulo pede o formato certo; isto aqui é o que
 * **mostra** o resultado na tela do ensaio, para a dona ver o que a cliente
 * veria.
 *
 * Devolve **segmentos**, e nunca uma string com marcação. O texto vem de um
 * modelo, que por sua vez leu o acervo da clínica e a mensagem de alguém: é
 * entrada não confiável em dois níveis. Devolver marcação pronta empurraria
 * quem renderiza para injetar HTML cru no documento, e aí o caminho entre "uma
 * cliente escreveu" e "o navegador executou" fica com uma decisão de distância.
 * Segmento não tem esse caminho: o React escapa cada texto sozinho.
 *
 * Puro: sem relógio, sem rede, sem DOM.
 */

export type Marca = "negrito" | "italico" | "riscado" | "mono";

export interface Segmento {
	texto: string;
	/** Vazio é texto comum. Podem se acumular: negrito dentro de itálico. */
	marcas: Marca[];
}

export interface LinhaFormatada {
	segmentos: Segmento[];
}

/**
 * Os quatro pares, na ordem em que são procurados.
 *
 * A crase tripla vem primeiro porque o que está dentro dela é literal — um
 * asterisco ali é um asterisco, não negrito. Procurar negrito antes cortaria o
 * bloco ao meio.
 */
const PARES: ReadonlyArray<{ marca: Marca; padrao: RegExp }> = [
	{ marca: "mono", padrao: /```([\s\S]+?)```/ },
	{ marca: "negrito", padrao: /\*([^*\n]+)\*/ },
	{ marca: "italico", padrao: /_([^_\n]+)_/ },
	{ marca: "riscado", padrao: /~([^~\n]+)~/ },
];

/**
 * Quebra o texto em linhas de segmentos.
 *
 * A quebra de linha é preservada como estrutura, e não como `\n` dentro de um
 * segmento: a atendente manda três balões curtos e o modelo imita isso com
 * quebras. Quem renderiza precisa poder dar a cada linha o espaço que ela tem
 * no WhatsApp.
 */
export function lerFormatacao(texto: string): LinhaFormatada[] {
	return texto.split("\n").map((linha) => ({ segmentos: segmentar(linha, []) }));
}

function segmentar(texto: string, herdadas: readonly Marca[]): Segmento[] {
	if (texto === "") return [];

	for (const par of PARES) {
		const m = texto.match(par.padrao);
		if (!m || m.index === undefined) continue;

		const antes = texto.slice(0, m.index);
		const dentro = m[1] ?? "";
		const depois = texto.slice(m.index + m[0].length);

		return [
			...segmentar(antes, herdadas),
			/**
			 * Dentro de monoespaçado não se procura mais nada: o conteúdo é
			 * literal, que é a razão de alguém usar crase.
			 */
			...(par.marca === "mono"
				? [{ texto: dentro, marcas: [...herdadas, par.marca] }]
				: segmentar(dentro, [...herdadas, par.marca])),
			...segmentar(depois, herdadas),
		];
	}

	return [{ texto, marcas: [...herdadas] }];
}

/**
 * O texto sem nenhuma marcação.
 *
 * É o que precisa ser conferido, guardado e medido: o guarda-corpo julga o que a
 * cliente vai **ler**, e um asterisco no meio de uma palavra não pode ser o que
 * salva a frase de ser barrada.
 */
export function semFormatacao(texto: string): string {
	return lerFormatacao(texto)
		.map((l) => l.segmentos.map((s) => s.texto).join(""))
		.join("\n");
}
