import { MAX_CONVERSAS_NO_PACOTE } from "@pelevia/core";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { conversasDoZip, MAX_BYTES_POR_CONVERSA } from "./whatsapp";

const bytes = (s: string) => new TextEncoder().encode(s);

/** Um zip de verdade, montado aqui: o formato é o que está sendo testado. */
function zipar(arquivos: Record<string, string | Uint8Array>): Uint8Array {
	const entradas: Record<string, Uint8Array> = {};
	for (const [nome, conteudo] of Object.entries(arquivos)) {
		entradas[nome] = typeof conteudo === "string" ? bytes(conteudo) : conteudo;
	}
	return zipSync(entradas);
}

describe("conversasDoZip", () => {
	it("acha o histórico do iOS e do Android", () => {
		const z = zipar({
			"_chat.txt": "conversa do iphone",
			"Conversa do WhatsApp com Marina.txt": "conversa do android",
		});

		expect(conversasDoZip(z).map((c) => c.texto)).toEqual([
			"conversa do iphone",
			"conversa do android",
		]);
	});

	/**
	 * Foto e áudio de uma conversa de clínica são o material mais sensível deste
	 * produto, e o jeito de falar de alguém não está neles.
	 */
	it("não lê mídia", () => {
		const z = zipar({
			"_chat.txt": "só isto interessa",
			"IMG-20260101-WA0001.jpg": new Uint8Array([0xff, 0xd8, 0xff]),
			"PTT-20260101-WA0002.opus": new Uint8Array([0x4f, 0x67, 0x67]),
		});

		const achadas = conversasDoZip(z);
		expect(achadas).toHaveLength(1);
		expect(achadas[0]?.texto).toBe("só isto interessa");
	});

	/**
	 * O Finder acrescenta `__MACOSX/._arquivo` para cada arquivo de verdade. Sem
	 * o filtro, a tela ofereceria cada conversa duas vezes — uma ilegível.
	 */
	it("ignora o lixo que o Finder acrescenta", () => {
		const z = zipar({
			"_chat.txt": "a conversa",
			"__MACOSX/._chat.txt": "lixo",
			".DS_Store": "lixo",
		});

		expect(conversasDoZip(z)).toHaveLength(1);
	});

	it("ordena para a tela poder numerar", () => {
		const z = zipar({ "c.txt": "c", "a.txt": "a", "b.txt": "b" });
		expect(conversasDoZip(z).map((c) => c.nome)).toEqual(["a.txt", "b.txt", "c.txt"]);
	});

	/** O teto existe porque a análise chama o modelo uma vez por conversa. */
	it("para no teto de conversas", () => {
		const muitas: Record<string, string> = {};
		for (let i = 0; i < MAX_CONVERSAS_NO_PACOTE + 5; i++) {
			muitas[`conversa-${String(i).padStart(3, "0")}.txt`] = `texto ${i}`;
		}

		expect(conversasDoZip(zipar(muitas))).toHaveLength(MAX_CONVERSAS_NO_PACOTE);
	});

	/** Texto grande demais não é conversa; é outra coisa com extensão .txt. */
	it("descarta arquivo acima do teto de bytes", () => {
		const z = zipar({
			"gigante.txt": "x".repeat(MAX_BYTES_POR_CONVERSA + 1),
			"boa.txt": "conversa",
		});

		expect(conversasDoZip(z).map((c) => c.nome)).toEqual(["boa.txt"]);
	});

	it("zip sem nenhuma conversa devolve vazio, não estoura", () => {
		expect(conversasDoZip(zipar({ "foto.jpg": "x" }))).toEqual([]);
	});
});
