import { createHash } from "node:crypto";

/**
 * O hash do conteúdo de um registro clínico.
 *
 * O detalhe que faz tudo funcionar ou nada funcionar: **`jsonb` do Postgres
 * não guarda ordem de chave**. O que foi escrito como `{lote, produto}` volta
 * como `{produto, lote}`, e um hash de `JSON.stringify` direto acusaria
 * adulteração em cima de uma linha intacta — todo dia, em toda linha. Por isso
 * o hash é sobre a **forma canônica**: chaves ordenadas, recursivamente.
 *
 * Isto não é assinatura. Não prova quem escreveu. Prova que a linha lida é a
 * linha escrita — que é o que detecta mexida feita por fora da aplicação.
 */

export type ValorDeCorpo = string | number | boolean | null | ValorDeCorpo[] | CorpoClinico;
export interface CorpoClinico {
	[campo: string]: ValorDeCorpo;
}

/** JSON com as chaves em ordem, em qualquer profundidade. */
export function formaCanonica(valor: ValorDeCorpo): string {
	if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
	if (Array.isArray(valor)) return `[${valor.map(formaCanonica).join(",")}]`;

	const campos = Object.keys(valor)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${formaCanonica(valor[k] as ValorDeCorpo)}`);
	return `{${campos.join(",")}}`;
}

export function hashDoConteudo(corpo: CorpoClinico): Buffer {
	return createHash("sha256").update(formaCanonica(corpo), "utf8").digest();
}

/**
 * Confere um registro contra o hash guardado.
 *
 * `timingSafeEqual` exige tamanhos iguais e explode se diferirem, e um hash
 * truncado no banco é exatamente o caso em que se quer resposta, não exceção.
 */
export function conteudoIntacto(corpo: CorpoClinico, hashGuardado: Uint8Array): boolean {
	const atual = hashDoConteudo(corpo);
	if (atual.length !== hashGuardado.length) return false;
	let diferenca = 0;
	for (let i = 0; i < atual.length; i++)
		diferenca |= (atual[i] as number) ^ (hashGuardado[i] as number);
	return diferenca === 0;
}
