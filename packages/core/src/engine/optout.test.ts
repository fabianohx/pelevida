import { describe, expect, it } from "vitest";
import { CONFIRMACAO_DE_SAIDA, ehConfirmacaoDeSaida, pediuParaSair } from "./optout";

describe("a lista de saída", () => {
	it("reconhece as formas comuns de pedir para sair", () => {
		/** Alguém tentando sair e não conseguindo é uma reclamação no Procon. */
		for (const t of [
			"PARE",
			"parar",
			"Sair",
			"me tira dessa lista",
			"não quero mais receber",
			"descadastrar",
			"cancelar",
			"stop",
		]) {
			expect(pediuParaSair(t)).toBe(true);
		}
	});

	it("mensagem normal não é confundida com saída", () => {
		for (const t of ["Oi, quero marcar", "Pode ser quinta?", "Obrigada!"]) {
			expect(pediuParaSair(t)).toBe(false);
		}
	});

	it("espaço antes não atrapalha", () => {
		expect(pediuParaSair("   PARE  ")).toBe(true);
	});

	it("a confirmação de saída não tenta reverter a decisão", () => {
		/** Silêncio depois de "PARE" faz a pessoa mandar de novo achando que falhou. */
		expect(CONFIRMACAO_DE_SAIDA).toMatch(/não vai mais receber/);
		expect(CONFIRMACAO_DE_SAIDA).not.toMatch(/tem certeza|confirme|responda/i);
	});
});

/**
 * A porta estreita que substitui o bypass.
 *
 * Não existe parâmetro para mandar outro texto a quem pediu para sair. Se
 * alguém aproveitar o caminho da confirmação para enviar qualquer outra coisa,
 * esbarra aqui.
 */
describe("só a confirmação exata sai para quem saiu", () => {
	it("aceita o texto exato", () => {
		expect(ehConfirmacaoDeSaida(CONFIRMACAO_DE_SAIDA)).toBe(true);
	});

	it("recusa qualquer outro texto, inclusive quase igual", () => {
		expect(ehConfirmacaoDeSaida(`${CONFIRMACAO_DE_SAIDA} `)).toBe(false);
		expect(ehConfirmacaoDeSaida(CONFIRMACAO_DE_SAIDA.replace("Pronto", "Ok"))).toBe(false);
		expect(ehConfirmacaoDeSaida("Tem certeza que quer sair? Temos uma promoção.")).toBe(false);
		expect(ehConfirmacaoDeSaida("")).toBe(false);
	});
});
