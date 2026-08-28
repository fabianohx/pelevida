import { describe, expect, it } from "vitest";
import { MAX_CHARS_DA_PERGUNTA, MAX_CHARS_DA_RESPOSTA, validarFaq } from "./faq";

const par = (pergunta: string, resposta: string) => validarFaq({ pergunta, resposta });

describe("validarFaq", () => {
	/**
	 * A busca compara o que a **cliente escreveu** com o que está guardado, e quem
	 * se parece com "vocês abrem sábado?" é a pergunta — não o horário. Indexar só
	 * a resposta faria a FAQ nunca ser encontrada.
	 */
	it("guarda a pergunta junto da resposta", () => {
		const r = par("vocês abrem sábado?", "Abrimos das 9h às 14h.");
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.corpo).toContain("vocês abrem sábado?");
		expect(r.corpo).toContain("Abrimos das 9h às 14h.");
	});

	/**
	 * Sem os rótulos, o trecho chega ao prompt como duas frases soltas e o modelo
	 * não sabe qual é a resposta — o que produz um agente respondendo com a
	 * pergunta.
	 */
	it("marca qual lado é qual", () => {
		const r = par("abre sábado?", "abre sim");
		expect(r.ok && r.corpo.startsWith("Pergunta:")).toBe(true);
		expect(r.ok && r.corpo).toContain("\nResposta:");
	});

	it("o título é a pergunta, que é como ela procura", () => {
		const r = par("  vocês abrem sábado?  ", "sim");
		expect(r.ok && r.titulo).toBe("vocês abrem sábado?");
	});

	it("título longo é cortado com reticência", () => {
		const r = par("a".repeat(120), "sim");
		expect(r.ok && r.titulo.endsWith("…")).toBe(true);
		expect(r.ok && r.titulo.length).toBeLessThanOrEqual(80);
	});

	it("recusa os dois lados vazios, com recado diferente", () => {
		expect(par("   ", "resposta")).toMatchObject({ ok: false, motivo: "pergunta_vazia" });
		expect(par("pergunta", "   ")).toMatchObject({ ok: false, motivo: "resposta_vazia" });
	});

	/** Resposta que não cabe aqui é documento, e o acervo já tem espécie para isso. */
	it("recusa o que é longo demais para ser uma FAQ", () => {
		expect(par("p".repeat(MAX_CHARS_DA_PERGUNTA + 1), "r")).toMatchObject({
			ok: false,
			motivo: "pergunta_longa",
		});
		const longa = par("p", "r".repeat(MAX_CHARS_DA_RESPOSTA + 1));
		expect(longa).toMatchObject({ ok: false, motivo: "resposta_longa" });
		expect(longa.ok === false && longa.recado).toContain("Documentos");
	});

	it("apara os espaços antes de medir", () => {
		expect(par(`  ${"p".repeat(MAX_CHARS_DA_PERGUNTA)}  `, "r").ok).toBe(true);
	});
});
