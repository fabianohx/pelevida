import type { ObjectStore } from "@pelevia/ports";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buscadorDoAcervo } from "./buscador";
import { DocumentoIlegivelError, extrairTexto, tipoDe } from "./index";

/**
 * A extração de texto dos arquivos que a clínica sobe.
 *
 * O PDF não tem teste aqui de propósito: um fixture binário mínimo que exercite
 * o pdf.js de verdade é grande e frágil, e um pequeno o bastante para caber no
 * repositório testaria o parser de brinquedo em vez do caminho real. Esse
 * caminho foi conferido contra um PDF de verdade, à mão, e o que o protege no
 * dia a dia é a tela — arquivo que não extrai texto vira fonte em quarentena
 * com a contagem de trechos em zero, que é justamente o número que a Base
 * mostra.
 */

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function docx(xml: string): Uint8Array {
	return zipSync({ "word/document.xml": strToU8(xml) });
}

const CORPO = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>
<w:p><w:r><w:t>Tabela de preços 2026</w:t></w:r></w:p>
<w:p><w:r><w:t>Limpeza de pele</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>cento e oitenta</w:t></w:r></w:p>
<w:p><w:r><w:t>Cliente &amp; acompanhante</w:t></w:r></w:p>
</w:body></w:document>`;

describe("word", () => {
	it("tira o texto de dentro do zip", async () => {
		const t = await extrairTexto(docx(CORPO), DOCX);

		expect(t).toContain("Tabela de preços 2026");
		expect(t).toContain("Limpeza de pele");
	});

	/**
	 * Sem isso o documento inteiro chega como um parágrafo só, e o corte em
	 * trechos perde a única fronteira que o autor deu.
	 */
	it("cada parágrafo vira uma linha", async () => {
		const linhas = (await extrairTexto(docx(CORPO), DOCX)).split("\n").filter(Boolean);
		expect(linhas).toHaveLength(3);
	});

	it("entidade XML volta a ser o caractere", async () => {
		expect(await extrairTexto(docx(CORPO), DOCX)).toContain("Cliente & acompanhante");
	});

	it("nenhuma etiqueta sobra no texto", async () => {
		expect(await extrairTexto(docx(CORPO), DOCX)).not.toMatch(/<[^>]+>/);
	});

	/** Um zip que não é `.docx` — o recado tem que dizer isso, não "vazio". */
	it("zip sem word/document.xml é recusado com motivo", async () => {
		const outro = zipSync({ "leiame.txt": strToU8("nada") });
		await expect(extrairTexto(outro, DOCX)).rejects.toThrow(/word\/document\.xml/);
	});
});

describe("texto puro", () => {
	it("passa direto", async () => {
		const bytes = new TextEncoder().encode("  protocolo de microagulhamento  ");
		expect(await extrairTexto(bytes, "text/plain")).toBe("protocolo de microagulhamento");
	});
});

describe("o que não entra", () => {
	/**
	 * Recusar na porta com um recado acionável é melhor que aceitar e devolver
	 * trinta trechos de lixo que ninguém audita.
	 */
	it("o .doc antigo é recusado dizendo o que fazer", async () => {
		await expect(extrairTexto(new Uint8Array([1]), "application/msword")).rejects.toThrow(
			/salve como \.docx/i,
		);
	});

	it("planilha é mandada para a importação de dados", async () => {
		await expect(extrairTexto(new Uint8Array([1]), "application/vnd.ms-excel")).rejects.toThrow(
			/importação de dados/i,
		);
	});

	it("tipo desconhecido diz qual era", async () => {
		await expect(extrairTexto(new Uint8Array([1]), "image/png")).rejects.toThrow(/image\/png/);
	});

	it("a recusa é sempre do tipo nomeado", async () => {
		await expect(extrairTexto(new Uint8Array([1]), "image/png")).rejects.toBeInstanceOf(
			DocumentoIlegivelError,
		);
	});
});

describe("o catálogo de tipos", () => {
	it("reconhece os quatro que sabemos ler", () => {
		expect(tipoDe("application/pdf")).toBe("pdf");
		expect(tipoDe(DOCX)).toBe("docx");
		expect(tipoDe("text/plain")).toBe("texto");
		expect(tipoDe("text/markdown")).toBe("texto");
	});

	it("o resto é nulo, não um palpite", () => {
		expect(tipoDe("application/octet-stream")).toBeNull();
		expect(tipoDe("")).toBeNull();
	});
});

describe("o buscador do acervo", () => {
	const store = (conteudo: Uint8Array | null): ObjectStore => ({
		gravar: async () => {
			throw new Error("não usado");
		},
		urlTemporaria: async () => "",
		ler: async () => conteudo,
	});

	it("endereço http vai para a rede", async () => {
		const buscar = buscadorDoAcervo({
			web: async (l) => ({ texto: `baixei ${l}`, bytes: 7 }),
			store: store(null),
		});

		expect(await buscar("https://exemplo.test/x")).toEqual({
			texto: "baixei https://exemplo.test/x",
			bytes: 7,
		});
	});

	it("chave de armazenamento vai para o disco, e a extensão diz como ler", async () => {
		const buscar = buscadorDoAcervo({
			web: async () => {
				throw new Error("não devia ir à rede");
			},
			store: store(new TextEncoder().encode("protocolo")),
		});

		expect(await buscar("acervo/abc.txt")).toEqual({ texto: "protocolo", bytes: 9 });
	});

	/**
	 * O arquivo sumiu do armazenamento e a fonte continua no banco. É erro de
	 * operação, e o recado tem que dizer isso — "documento vazio" faria a
	 * clínica subir de novo sem resolver nada.
	 */
	it("arquivo ausente diz que sumiu do armazenamento", async () => {
		const buscar = buscadorDoAcervo({
			web: async () => ({ texto: "", bytes: 0 }),
			store: store(null),
		});
		await expect(buscar("acervo/sumiu.pdf")).rejects.toThrow(/não está mais no armazenamento/);
	});

	it("extensão que não sabemos ler é recusada", async () => {
		const buscar = buscadorDoAcervo({
			web: async () => ({ texto: "", bytes: 0 }),
			store: store(new Uint8Array([1])),
		});
		await expect(buscar("acervo/x.zip")).rejects.toThrow(/\.zip/);
	});
});
