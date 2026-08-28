import { describe, expect, it } from "vitest";
import { MAX_CHARS } from "../engine/guarda-corpo";
import { avaliarResposta } from "./resposta";

/**
 * O que o agente escreveu, conferido antes de virar mensagem. A regra 4 não
 * abre exceção para conversa.
 */

const OK = "Abrimos de terça a sábado, das 9h às 19h. Quer que eu peça para a recepção confirmar?";

describe("avaliarResposta", () => {
	it("deixa passar uma resposta comum", () => {
		const v = avaliarResposta(OK);
		expect(v.veredicto).toBe("pass");
		expect(v.problemas).toEqual([]);
	});

	it("barra promessa de resultado", () => {
		const v = avaliarResposta("Fica perfeito, garanto o resultado já na primeira sessão.");
		expect(v.veredicto).toBe("block");
		expect(v.problemas.map((p) => p.regra)).toContain("no_promised_result");
	});

	it("barra preço", () => {
		const v = avaliarResposta("A sessão sai por R$ 250.");
		expect(v.problemas.map((p) => p.regra)).toContain("no_price_claim");
	});

	it("barra dado pessoal", () => {
		const v = avaliarResposta("Confirmei no cadastro do CPF 123.456.789-09.");
		expect(v.problemas.map((p) => p.regra)).toContain("no_personal_data");
	});

	/**
	 * O agente não tem capacidade nenhuma. "Já agendei" é falso no instante em
	 * que é escrito, e a clínica só descobre no dia seguinte, com a cadeira
	 * vazia.
	 */
	it("barra o agente dizendo que agendou", () => {
		for (const frase of [
			"Pronto, agendei para sexta às 15h.",
			"Já está marcado para você.",
			"Enviei o lembrete para a recepção.",
		]) {
			const v = avaliarResposta(frase);
			expect(
				v.problemas.map((p) => p.regra),
				frase,
			).toContain("no_action_claim");
		}
	});

	it("barra resposta longa demais", () => {
		expect(avaliarResposta("a".repeat(MAX_CHARS + 1)).veredicto).toBe("block");
	});

	it("barra resposta vazia", () => {
		expect(avaliarResposta("   ").veredicto).toBe("block");
	});

	/**
	 * Consentimento, horário de silêncio e duplicata são do motor noturno. Quem
	 * escreveu primeiro foi a cliente, e responder "vocês abrem sábado?" às 23h
	 * não é insistência.
	 */
	it("não aplica as regras de contexto do motor", () => {
		const codigos = avaliarResposta(OK).regras.map((r) => r.regra);
		expect(codigos).not.toContain("no_consent");
		expect(codigos).not.toContain("quiet_hours");
		expect(codigos).not.toContain("duplicate_recent");
		expect(codigos).not.toContain("opted_out");
	});

	it("relata todas as regras, e não só a primeira que falhou", () => {
		const v = avaliarResposta("Garanto o resultado, e sai por R$ 250.");
		expect(v.problemas.length).toBeGreaterThan(1);
		expect(v.regras.length).toBe(8);
	});
});
