import type { ObjectStore } from "@pelevia/ports";
import { DocumentoIlegivelError, extrairTexto } from "./index";

/**
 * O `buscar` do worker do acervo, para as duas espécies que têm endereço.
 *
 * `link` e `document` chegam à ingestão pelo mesmo campo, `locator`, e sempre
 * chegaram: um é URL, o outro é chave no armazenamento. Faltava quem separasse
 * os dois — o worker só sabia baixar HTTP, então documento subido ficava
 * `pending` para sempre.
 *
 * A separação é por **forma do endereço**, e não por um campo de tipo, porque o
 * `locator` já diz: `https://…` é rede, o resto é chave. Um campo a mais seria
 * uma segunda fonte de verdade sobre a mesma coisa, e as duas divergem no dia
 * em que alguém edita uma.
 */

/** Extensão → mime. A chave do objeto carrega a extensão de propósito. */
const POR_EXTENSAO: Record<string, string> = {
	pdf: "application/pdf",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	txt: "text/plain",
	md: "text/markdown",
};

export interface OpcoesDoBuscadorDeAcervo {
	/** O buscador de rede, para `link`. */
	web(locator: string): Promise<{ texto: string; bytes: number }>;
	/** Onde o documento foi gravado. */
	store: ObjectStore;
}

export function buscadorDoAcervo(opts: OpcoesDoBuscadorDeAcervo) {
	return async (locator: string): Promise<{ texto: string; bytes: number }> => {
		if (/^https?:\/\//i.test(locator)) return opts.web(locator);

		const bytes = await opts.store.ler(locator);
		if (bytes === null) {
			/**
			 * A fonte existe no banco e o arquivo não existe no disco. Acontece
			 * quando o armazenamento troca sem migrar, e é erro de operação — o
			 * recado tem que dizer isso, em vez de "documento vazio", que faria a
			 * clínica subir o arquivo de novo sem resolver nada.
			 */
			throw new DocumentoIlegivelError(
				`O arquivo ${locator} não está mais no armazenamento. Suba de novo.`,
			);
		}

		const extensao = locator.split(".").pop()?.toLowerCase() ?? "";
		const mime = POR_EXTENSAO[extensao];
		if (mime === undefined) {
			throw new DocumentoIlegivelError(`Não sei ler um arquivo .${extensao}.`);
		}

		/**
		 * O tamanho é lido **antes** de extrair.
		 *
		 * O leitor de PDF assume a posse do buffer e o desanexa — depois da
		 * chamada, `byteLength` é zero. O sintoma seria toda fonte de documento
		 * gravada com zero bytes em `knowledge_sources`, que é o número que a
		 * Base mostra para dizer se o arquivo foi lido.
		 */
		const tamanho = bytes.byteLength;
		return { texto: await extrairTexto(bytes, mime), bytes: tamanho };
	};
}
