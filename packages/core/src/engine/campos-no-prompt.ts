import { limparParaPrompt } from "../privacy/prompt";
import { contemDadoPessoalObvio, contemTermoSensivel } from "../privacy/terms";
import type { DefinicaoDeCampo, ValorDeCampo } from "../registry/campos";
import { textoDoValor } from "../registry/campos";

/**
 * O que os campos personalizados podem contar ao modelo.
 *
 * A clínica passou a poder anotar o que quiser sobre uma cliente, e boa parte
 * disso é exatamente o que faltava para o agente decidir: quem indicou, qual o
 * fototipo, quando começou o tratamento. Deixar isso fora do prompt é ter o
 * dado e não usá-lo.
 *
 * O que **não** pode mudar por causa disso é a ordem das coisas. A regra 5 diz
 * que o filtro de privacidade roda antes da chamada ao modelo, e é aqui.
 *
 * ## Quatro peneiras, nesta ordem
 *
 * 1. **Lista branca por campo.** Só `visivelParaAgente`. Um campo novo não
 *    chega ao modelo por omissão; quem decide é a clínica, campo a campo.
 * 2. **Nunca clínico.** Já é impossível pela restrição no banco — a peneira
 *    aqui existe porque restrição de banco protege contra escrita, e esta
 *    função protege contra leitura de uma linha antiga.
 * 3. **O valor passa pela lista de termos sensíveis.** A marcação é do campo,
 *    e o valor é digitado depois: "Como conheceu" é inofensivo até alguém
 *    escrever "veio pelo grupo de emagrecimento". A mesma lista de
 *    `privacy/terms.ts`, nunca redeclarada.
 * 4. **Rótulo e valor são entrada não confiável.** Os dois são texto que a
 *    clínica digita e que vai para dentro de um prompt. É a superfície de
 *    injeção mais óbvia que este produto tem.
 *
 * O modelo **não é avisado** de que um campo foi retirado. Dizer a ele "existe
 * uma informação que você não pode usar" é contar que ela existe. Quem precisa
 * saber é a clínica, e para isso a função devolve `ocultos`.
 */

/** Um prompt com trinta anotações dilui as instruções e custa caro à toa. */
export const MAX_CAMPOS_NO_PROMPT = 8;
export const MAX_CHARS_DO_VALOR = 60;

export interface CamposParaOModelo {
	/** Por rótulo já limpo. É o que entra em `ComposeInput.clientFields`. */
	campos: Record<string, string>;
	/**
	 * O que ficou de fora e por quê. **Não vai para o modelo** — é o que a tela
	 * mostra a quem perguntar por que o agente não citou a anotação.
	 */
	ocultos: Array<{ rotulo: string; motivo: MotivoDeOcultacao }>;
}

export type MotivoDeOcultacao = "nao_liberado" | "clinico" | "sensivel" | "excedeu_o_teto";

export function camposParaOModelo(
	definicoes: readonly DefinicaoDeCampo[],
	valores: Readonly<Record<string, ValorDeCampo>>,
): CamposParaOModelo {
	const campos: Record<string, string> = {};
	const ocultos: CamposParaOModelo["ocultos"] = [];

	/**
	 * Ordenado pela posição que a clínica escolheu. Quando o teto corta, corta
	 * o que ela pôs por último — que é a ordem que ela consegue prever.
	 */
	const candidatos = [...definicoes]
		.filter((d) => !d.arquivadoEm && valores[d.id] !== undefined)
		.sort((a, b) => a.posicao - b.posicao || a.rotulo.localeCompare(b.rotulo));

	for (const d of candidatos) {
		const valor = valores[d.id] as ValorDeCampo;

		if (d.clinico) {
			ocultos.push({ rotulo: d.rotulo, motivo: "clinico" });
			continue;
		}
		if (!d.visivelParaAgente) {
			ocultos.push({ rotulo: d.rotulo, motivo: "nao_liberado" });
			continue;
		}

		const texto = textoDoValor(d, valor);
		/**
		 * O rótulo entra na conferência junto com o valor. Um campo chamado
		 * "Protocolo de emagrecimento" com valor "sim" seria liberado se só o
		 * valor fosse olhado — e o rótulo é o que vai escrito no prompt.
		 */
		const alvo = `${d.rotulo} ${texto}`;
		if (contemTermoSensivel(alvo) || contemDadoPessoalObvio(alvo)) {
			ocultos.push({ rotulo: d.rotulo, motivo: "sensivel" });
			continue;
		}

		if (Object.keys(campos).length >= MAX_CAMPOS_NO_PROMPT) {
			ocultos.push({ rotulo: d.rotulo, motivo: "excedeu_o_teto" });
			continue;
		}

		const rotulo = limparParaPrompt(d.rotulo, 40);
		const limpo = limparParaPrompt(texto, MAX_CHARS_DO_VALOR);
		/** Rótulo que virou vazio depois da limpeza era só marcação. */
		if (rotulo === "" || limpo === "") continue;
		campos[rotulo] = limpo;
	}

	return { campos, ocultos };
}

/**
 * Confere o que já foi montado. Vazio é o esperado.
 *
 * Uma segunda barreira sobre a seleção, no mesmo espírito de
 * `fatosProibidosEm`: a seleção é código editado por gente, e esta é a rede
 * embaixo. Roda sobre o resultado, não sobre a entrada, então pega inclusive um
 * campo que tenha chegado por outro caminho.
 */
export function camposSensiveisEm(campos: Readonly<Record<string, string>>): string[] {
	return Object.entries(campos)
		.filter(([k, v]) => contemTermoSensivel(`${k} ${v}`) || contemDadoPessoalObvio(`${k} ${v}`))
		.map(([k]) => k);
}
