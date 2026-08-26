/**
 * O nome da cliente, como se escreve.
 *
 * O Belle exporta em caixa alta: `ELIENE DE FÁTIMA RODRIGUES DE MESQUITA`. A
 * base importada tem mil trezentas e setenta e oito assim, e a tela herdou o
 * grito — um Radar com cinco nomes berrando parece planilha exportada, não
 * produto.
 *
 * A correção é de **exibição**, não de gravação. O que está em `clients.name` é
 * o que a clínica digitou lá, e reescrever o dado apagaria a grafia que a dona
 * escolheu — inclusive as que já estão certas. Aqui só se conserta o que é
 * evidentemente maiúscula de sistema.
 *
 * Nada é adivinhado: um nome que já tem minúscula em algum lugar passa
 * intacto. `MARIA` vira `Maria`, mas `de Souza` continua `de Souza` e
 * `McDonald` continua `McDonald`.
 */

/**
 * Partículas que ficam minúsculas no meio do nome.
 *
 * `Ana de Souza`, e não `Ana De Souza`. A primeira palavra escapa da regra
 * mesmo quando é partícula, porque um nome não começa com minúscula.
 */
const PARTICULAS = new Set(["de", "da", "do", "das", "dos", "e", "di", "du", "del", "van", "von"]);

export function nomeDeExibicao(nome: string): string {
	/**
	 * Só age quando o nome inteiro está em caixa alta. Qualquer minúscula é
	 * sinal de que alguém escreveu à mão, e mão humana vence heurística.
	 */
	if (nome !== nome.toUpperCase()) return nome;

	return nome
		.toLocaleLowerCase("pt-BR")
		.split(/(\s+)/)
		.map((pedaco, i) => {
			if (pedaco.trim() === "") return pedaco;
			if (i > 0 && PARTICULAS.has(pedaco)) return pedaco;
			/**
			 * O corte é por hífen também: `MARIA-CLARA` vira `Maria-Clara`. Sem
			 * isso, o hífen come a maiúscula da segunda metade.
			 */
			return pedaco
				.split("-")
				.map((p) => (p === "" ? p : p[0]?.toLocaleUpperCase("pt-BR") + p.slice(1)))
				.join("-");
		})
		.join("");
}
