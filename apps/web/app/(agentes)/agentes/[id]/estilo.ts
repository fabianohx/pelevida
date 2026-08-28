/**
 * As classes que as telas do módulo compartilham.
 *
 * Existe porque a mesma caixa de texto aparece em três lugares — o prompt em
 * Configuração, a mensagem no Teste, o guia em Jeito de falar — e as três já
 * tinham divergido: uma delas ficou sem o realce de foco porque ninguém
 * propagou a mudança. Classe copiada não avisa quando envelhece.
 *
 * Não é um componente de propósito: os três `textarea` têm `rows`, `name`,
 * `placeholder` e teclado próprios, e envolver isso num componente pediria
 * repassar meia dúzia de props para ganhar uma string.
 */
export const ENTRADA =
	"w-full rounded-sm border border-hairline bg-canvas px-md py-sm text-body-sm text-ink " +
	"transition-colors focus:border-border-strong focus:outline-none";

/**
 * Em centavos de dólar, com três casas: uma resposta custa menos de um centavo.
 *
 * Duas casas mostrariam `0,04 ¢` para tudo, e a diferença entre um motor e
 * outro — que é o que se veio medir — some no arredondamento.
 */
export function centavos(valor: number): string {
	return `${valor.toFixed(3)} ¢`;
}
