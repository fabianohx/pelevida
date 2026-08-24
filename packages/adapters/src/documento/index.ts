import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";

/**
 * Texto de um arquivo que a clínica subiu.
 *
 * O acervo já sabia ler link e prompt colado. Documento era a terceira espécie
 * do enum e não tinha caminho — e é a que a clínica mais tem: protocolo em PDF,
 * tabela de preço em Word, ficha de anamnese digitalizada.
 *
 * O que sai daqui é **texto puro**, e é tudo que o acervo quer. Não é conversão
 * fiel: negrito, tabela e cabeçalho se perdem de propósito. O que vai virar
 * trecho recuperável é a frase, e formatação preservada só faria o corte por
 * parágrafo tropeçar em marcação.
 *
 * **O texto extraído passa pelo classificador como qualquer outro**, no worker.
 * A regra 9 não abre exceção por o documento ter vindo de dentro: PDF de
 * prontuário digitalizado é o caminho mais curto entre dado sensível e prompt.
 */

export const TIPOS_ACEITOS = {
	"application/pdf": "pdf",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
	"text/plain": "texto",
	"text/markdown": "texto",
} as const;

export type TipoDeDocumento = (typeof TIPOS_ACEITOS)[keyof typeof TIPOS_ACEITOS];

/**
 * O `.doc` antigo fica de fora, e a recusa é explícita.
 *
 * É um formato binário proprietário anterior ao XML, e ler bem exige uma
 * biblioteca do tamanho do resto do pacote. Recusar na porta com um recado que
 * diz o que fazer — "salve como .docx" — é melhor que aceitar e devolver um
 * documento com trinta trechos de lixo que ninguém audita.
 */
export const RECUSADOS: Record<string, string> = {
	"application/msword": "O .doc antigo não é lido. Abra no Word e salve como .docx.",
	"application/vnd.ms-excel": "Planilha não entra no acervo. Use a importação de dados.",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
		"Planilha não entra no acervo. Use a importação de dados.",
};

export class DocumentoIlegivelError extends Error {
	constructor(motivo: string) {
		super(motivo);
		this.name = "DocumentoIlegivelError";
	}
}

export function tipoDe(mime: string): TipoDeDocumento | null {
	return TIPOS_ACEITOS[mime as keyof typeof TIPOS_ACEITOS] ?? null;
}

async function doPdf(bytes: Uint8Array): Promise<string> {
	const doc = await getDocumentProxy(bytes);
	/** `mergePages` devolve o documento inteiro numa string; sem ele, uma por página. */
	const { text } = await extractText(doc, { mergePages: true });
	return text;
}

/**
 * Um `.docx` é um zip com o texto em `word/document.xml`.
 *
 * A extração é descompactar e tirar o que está dentro de `<w:t>`. É pouco
 * código e é o que a biblioteca grande faria por baixo — a diferença dela é
 * fidelidade de formatação, que aqui é justamente o que se joga fora.
 *
 * `<w:p>` vira quebra de linha antes de as etiquetas saírem: sem isso o
 * documento inteiro chega como um parágrafo só, e o corte em trechos perde a
 * única fronteira que o autor deu.
 */
function doDocx(bytes: Uint8Array): string {
	const arquivos = unzipSync(bytes);
	const documento = arquivos["word/document.xml"];
	if (documento === undefined) {
		throw new DocumentoIlegivelError("O arquivo não parece um .docx — falta word/document.xml.");
	}

	return new TextDecoder()
		.decode(documento)
		.replace(/<\/w:p>/g, "\n")
		.replace(/<w:tab\b[^>]*\/>/g, "\t")
		.replace(/<[^>]+>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&")
		.replace(/[ \t]+/g, " ")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export async function extrairTexto(bytes: Uint8Array, mime: string): Promise<string> {
	const recusa = RECUSADOS[mime];
	if (recusa !== undefined) throw new DocumentoIlegivelError(recusa);

	const tipo = tipoDe(mime);
	if (tipo === null) throw new DocumentoIlegivelError(`Tipo de arquivo não aceito: ${mime}.`);

	try {
		if (tipo === "pdf") return (await doPdf(bytes)).trim();
		if (tipo === "docx") return doDocx(bytes);
		return new TextDecoder().decode(bytes).trim();
	} catch (e) {
		if (e instanceof DocumentoIlegivelError) throw e;
		throw new DocumentoIlegivelError(
			`Não consegui ler o arquivo: ${e instanceof Error ? e.message : String(e)}`,
		);
	}
}
