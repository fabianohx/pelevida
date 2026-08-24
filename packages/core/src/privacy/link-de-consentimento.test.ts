import { describe, expect, it } from "vitest";
import {
	CONFIRMACAO,
	DIAS_DE_VALIDADE,
	ehDecisao,
	estadoDoLink,
	mesmoToken,
	novoLink,
	RECADO,
	resumoDoToken,
	urlDoLink,
} from "./link-de-consentimento";

/**
 * O link de consentimento.
 *
 * O que estes testes protegem é o que faria a prova não valer: um token
 * previsível, um token guardado em claro, um link que nunca expira, e uma
 * página que conta a quem tenta se aquele endereço já existiu.
 */

const AGORA = new Date("2026-08-24T12:00:00Z");

describe("o token", () => {
	it("nunca sai igual duas vezes", () => {
		const vistos = new Set(Array.from({ length: 200 }, () => novoLink(AGORA).token));
		expect(vistos.size).toBe(200);
	});

	/** 32 bytes em base64url dão 43 caracteres. Menos que isso é entropia perdida. */
	it("tem 32 bytes de aleatório", () => {
		const { token } = novoLink(AGORA);
		expect(token).toHaveLength(43);
		expect(Buffer.from(token, "base64url")).toHaveLength(32);
	});

	/** Vai na URL: nada de `+`, `/` ou `=` para alguém escapar errado no caminho. */
	it("é seguro numa URL sem escapar nada", () => {
		for (let i = 0; i < 50; i++) {
			expect(novoLink(AGORA).token).toMatch(/^[A-Za-z0-9_-]+$/);
		}
	});

	/**
	 * **O que vai para o banco é o resumo.** Link aparece em log de servidor, em
	 * histórico de navegador e na prévia do WhatsApp; guardar o valor cru seria
	 * guardar a chave junto da fechadura.
	 */
	it("o que se guarda é o resumo, e ele não contém o token", () => {
		const { token, hash } = novoLink(AGORA);

		expect(hash).toHaveLength(32);
		expect(hash.toString("base64url")).not.toBe(token);
		expect(hash.toString("hex")).not.toContain(token);
	});

	it("o mesmo token dá o mesmo resumo, e outro dá outro", () => {
		expect(resumoDoToken("abc").equals(resumoDoToken("abc"))).toBe(true);
		expect(resumoDoToken("abc").equals(resumoDoToken("abd"))).toBe(false);
	});

	it("a comparação bate e recusa", () => {
		expect(mesmoToken(resumoDoToken("x"), resumoDoToken("x"))).toBe(true);
		expect(mesmoToken(resumoDoToken("x"), resumoDoToken("y"))).toBe(false);
		/** Tamanhos diferentes não podem estourar dentro do `timingSafeEqual`. */
		expect(mesmoToken(Buffer.from("curto"), resumoDoToken("x"))).toBe(false);
	});
});

describe("a validade", () => {
	it("expira em trinta dias", () => {
		const { expiraEm } = novoLink(AGORA);
		const dias = (expiraEm.getTime() - AGORA.getTime()) / 86_400_000;
		expect(dias).toBe(DIAS_DE_VALIDADE);
	});

	it("vale antes do prazo", () => {
		const l = { expiraEm: new Date("2026-09-01T00:00:00Z"), decididoEm: null };
		expect(estadoDoLink(l, AGORA)).toBe("valido");
	});

	/** Link de opt-in eterno é porta aberta que ninguém lembra de fechar. */
	it("no instante do prazo já não vale", () => {
		const l = { expiraEm: AGORA, decididoEm: null };
		expect(estadoDoLink(l, AGORA)).toBe("expirado");
	});

	/**
	 * Decidido ganha de expirado: quem respondeu no prazo e volta ao link depois
	 * tem que ler a resposta dela, não "peça um link novo".
	 */
	it("decidido vale mesmo depois de expirar", () => {
		const l = { expiraEm: new Date("2026-08-01T00:00:00Z"), decididoEm: new Date("2026-07-20") };
		expect(estadoDoLink(l, AGORA)).toBe("ja_decidido");
	});

	it("token que não existe é desconhecido", () => {
		expect(estadoDoLink(null, AGORA)).toBe("desconhecido");
	});
});

describe("o que a página conta", () => {
	/**
	 * Distinguir "nunca existiu" de "expirou" conta a quem enumera endereços que
	 * aquele já foi válido. E não ajuda quem chegou pelo link certo: para essa
	 * pessoa o caminho é o mesmo — pedir outro à clínica.
	 */
	it("expirado e desconhecido dizem exatamente a mesma coisa", () => {
		expect(RECADO.expirado).toBe(RECADO.desconhecido);
	});

	it("nenhum recado revela dado da pessoa", () => {
		for (const texto of [...Object.values(RECADO), ...Object.values(CONFIRMACAO)]) {
			expect(texto).not.toMatch(/\d{4}|@|\+55/);
		}
	});

	it("as duas confirmações dizem coisas diferentes", () => {
		expect(CONFIRMACAO.granted).not.toBe(CONFIRMACAO.refused);
		expect(CONFIRMACAO.refused).toMatch(/não vai/i);
	});
});

describe("a decisão que chega do formulário", () => {
	/** É a única coisa que a ação pública aceita de fora, além do token. */
	it("aceita só as duas palavras", () => {
		expect(ehDecisao("granted")).toBe(true);
		expect(ehDecisao("refused")).toBe(true);
		expect(ehDecisao("GRANTED")).toBe(false);
		expect(ehDecisao("sim")).toBe(false);
		expect(ehDecisao("")).toBe(false);
	});
});

describe("o endereço", () => {
	it("monta sem barra dobrada", () => {
		expect(urlDoLink("https://app.pelevia.com.br/", "t1", "abc")).toBe(
			"https://app.pelevia.com.br/c/t1/abc",
		);
		expect(urlDoLink("https://app.pelevia.com.br", "t1", "abc")).toBe(
			"https://app.pelevia.com.br/c/t1/abc",
		);
	});
});
