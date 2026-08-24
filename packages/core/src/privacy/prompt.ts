/**
 * Limpar texto que uma pessoa digitou, antes de ele entrar num prompt.
 *
 * O produto tem mais de um campo livre que acaba dentro de um prompt: o tom da
 * clínica, o rótulo de um campo personalizado, o valor que a recepção
 * preencheu. Todos são a mesma superfície de injeção, e todos precisam do mesmo
 * tratamento.
 *
 * Mora em `privacy/` e não em `engine/` porque tem dois consumidores em módulos
 * diferentes — `engine/composicao.ts` e `engine/campos-no-prompt.ts` — e o
 * segundo já é importado pelo primeiro. Uma cópia em cada lado é o desenho que
 * garante que a lista de padrões cresça num lugar só e não no outro; é a mesma
 * razão de `privacy/terms.ts` existir.
 */

/**
 * Tira o que finge ser estrutura do prompt, colapsa espaço e corta no tamanho.
 *
 * O corte é parâmetro porque o teto legítimo é diferente por campo: o tom da
 * clínica é um parágrafo, o valor de um campo personalizado é uma linha. O que
 * **não** varia é o conjunto de padrões — e é isso que esta função centraliza.
 */
export function limparParaPrompt(bruto: string, maxChars: number): string {
	return (
		bruto
			/** Blocos que parecem delimitador de sistema. */
			.replace(/```[\s\S]*?```/g, " ")
			.replace(/^\s*(system|assistant|user|human)\s*:/gim, " ")
			/** Marcação que finge ser estrutura do prompt. */
			.replace(/<\/?[a-z_]+>/gi, " ")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, maxChars)
	);
}
