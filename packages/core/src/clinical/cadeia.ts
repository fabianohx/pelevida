import type { RegistroClinico } from "./registro";

/**
 * As cadeias de correção, prontas para desenhar.
 *
 * Um registro corrigido não é apagado nem escondido: a correção aponta para ele
 * por `supersedes`, e a tela mostra os dois — o antigo riscado, o novo abaixo.
 * É o que responde "o que estava escrito antes", que é a pergunta que um
 * conselho faz e a única que um prontuário mutável não consegue responder.
 *
 * Puro de propósito. A montagem tem uma armadilha que só aparece em teste, e
 * ela não pode morar dentro de um componente.
 */

export type Cadeia = RegistroClinico[];

export function montarCadeias(registros: readonly RegistroClinico[]): Cadeia[] {
	const porId = new Map(registros.map((r) => [r.id, r]));
	const correcaoDe = new Map<string, RegistroClinico>();
	for (const r of registros) if (r.supersedes) correcaoDe.set(r.supersedes, r);

	/**
	 * Raiz é quem não corrige ninguém **presente na lista**.
	 *
	 * A segunda metade é a armadilha: filtrar só por `supersedes === null`
	 * some com a correção cujo original não veio na consulta — um registro
	 * clínico desaparecendo da tela sem erro nenhum. Aqui ela vira raiz da
	 * própria cadeia e continua visível.
	 */
	const raizes = registros.filter((r) => r.supersedes === null || !porId.has(r.supersedes));

	return raizes.map((raiz) => {
		const cadeia: Cadeia = [raiz];
		const vistos = new Set([raiz.id]);

		let proxima = correcaoDe.get(raiz.id);
		/**
		 * O `vistos` protege contra ciclo. O banco não deveria permitir um, mas
		 * um laço infinito numa tela de prontuário é o pior lugar para descobrir
		 * que "não deveria" e "não pode" são coisas diferentes.
		 */
		while (proxima && !vistos.has(proxima.id)) {
			cadeia.push(proxima);
			vistos.add(proxima.id);
			proxima = correcaoDe.get(proxima.id);
		}

		return cadeia;
	});
}

/** A versão que vale hoje é a última da cadeia. */
export function versaoVigente(cadeia: Cadeia): RegistroClinico {
	return cadeia[cadeia.length - 1] as RegistroClinico;
}
