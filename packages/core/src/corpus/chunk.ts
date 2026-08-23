/**
 * Divisão de um documento em trechos.
 *
 * Corta em fronteira de parágrafo quando dá, e só parte no meio quando um
 * parágrafo sozinho já passa do teto. Cortar por contagem de caracteres cega
 * separa a pergunta da resposta numa FAQ, e o trecho recuperado responde metade.
 */

export interface Trecho {
	ordinal: number;
	body: string;
}

export interface OpcoesDeCorte {
	/** Teto por trecho. ~2000 caracteres é cerca de 500 tokens. */
	maxChars?: number;
	/** Repetição entre trechos vizinhos, para não perder contexto na emenda. */
	overlapChars?: number;
}

const PADRAO = { maxChars: 2000, overlapChars: 150 };

export function dividirEmTrechos(texto: string, opts: OpcoesDeCorte = {}): Trecho[] {
	const maxChars = opts.maxChars ?? PADRAO.maxChars;
	const overlap = Math.min(opts.overlapChars ?? PADRAO.overlapChars, Math.floor(maxChars / 4));

	const limpo = texto.replace(/\r\n/g, "\n").trim();
	if (!limpo) return [];

	const paragrafos = limpo.split(/\n{2,}/).flatMap((p) => partirLongo(p.trim(), maxChars));

	const trechos: string[] = [];
	let atual = "";

	for (const p of paragrafos) {
		if (!p) continue;
		const candidato = atual ? `${atual}\n\n${p}` : p;
		if (candidato.length <= maxChars) {
			atual = candidato;
			continue;
		}
		if (atual) trechos.push(atual);
		atual =
			overlap > 0 && trechos.length > 0 ? `${cauda(trechos.at(-1) as string, overlap)}\n\n${p}` : p;
	}
	if (atual) trechos.push(atual);

	return trechos.map((body, ordinal) => ({ ordinal, body }));
}

/** Parágrafo maior que o teto: parte em frases, e só então em caracteres. */
function partirLongo(p: string, maxChars: number): string[] {
	if (p.length <= maxChars) return [p];

	const frases = p.split(/(?<=[.!?])\s+/);
	const saida: string[] = [];
	let atual = "";

	for (const f of frases) {
		if (f.length > maxChars) {
			if (atual) {
				saida.push(atual);
				atual = "";
			}
			for (let i = 0; i < f.length; i += maxChars) saida.push(f.slice(i, i + maxChars));
			continue;
		}
		const candidato = atual ? `${atual} ${f}` : f;
		if (candidato.length <= maxChars) atual = candidato;
		else {
			saida.push(atual);
			atual = f;
		}
	}
	if (atual) saida.push(atual);
	return saida;
}

function cauda(s: string, n: number): string {
	return s.length <= n ? s : s.slice(-n);
}
