import { describe, expect, it } from "vitest";
import {
	ALVO_DA_JANELA,
	CHARS_POR_TOKEN,
	falasQueViramMemoria,
	type MensagemGravada,
	pedidoDeResumo,
	planejarMemoria,
	TETO_DA_JANELA,
	tokensAproximados,
} from "./memoria";

/**
 * A propriedade que estes testes protegem é uma só: **nada se perde**. Toda
 * mensagem ou está literal na janela, ou está coberta pelo resumo. O modo de
 * falhar é silencioso — a conversa continua funcionando, só fica levemente
 * errada — então ele é conferido explicitamente em cada caso.
 */

const msg = (ordinal: number, texto: string, quem: MensagemGravada["quem"] = "cliente") => ({
	ordinal,
	quem,
	texto,
});

/** Uma mensagem de `tokens` tokens aproximados. */
const doTamanho = (ordinal: number, tokens: number) =>
	msg(ordinal, "x".repeat(tokens * CHARS_POR_TOKEN));

describe("planejarMemoria", () => {
	it("não resume nada enquanto a conversa cabe", () => {
		const mensagens = [msg(1, "oi"), msg(2, "olá", "agente"), msg(3, "vocês abrem sábado?")];
		const p = planejarMemoria(mensagens);

		expect(p.literais).toHaveLength(3);
		expect(p.aResumir).toEqual([]);
		expect(p.resumirAte).toBe(0);
	});

	it("só desliza depois do teto, não do alvo", () => {
		/** Acima do alvo e abaixo do teto: a folga entre os dois é o que evita
		 * resumir a cada turno pelo resto da conversa. */
		const mensagens = [doTamanho(1, ALVO_DA_JANELA + 100)];
		expect(planejarMemoria(mensagens).aResumir).toEqual([]);
	});

	it("quando desliza, sobra o alvo — e o que sai vai para o resumo", () => {
		const mensagens = Array.from({ length: 12 }, (_, i) => doTamanho(i + 1, 500));
		const p = planejarMemoria(mensagens);

		expect(p.aResumir.length).toBeGreaterThan(0);
		const gasto = p.literais.reduce((s, m) => s + tokensAproximados(m.texto), 0);
		expect(gasto).toBeLessThanOrEqual(ALVO_DA_JANELA);
	});

	it("nunca deixa buraco entre o resumo e a janela", () => {
		const mensagens = Array.from({ length: 20 }, (_, i) => doTamanho(i + 1, 400));
		const p = planejarMemoria(mensagens);

		const primeiraLiteral = p.literais[0]?.ordinal as number;
		expect(p.resumirAte).toBe(primeiraLiteral - 1);

		// E a soma das duas partes é a conversa inteira, sem sobra nem falta.
		const cobertos = [...p.aResumir, ...p.literais].map((m) => m.ordinal);
		expect(cobertos).toEqual(mensagens.map((m) => m.ordinal));
	});

	it("não traz de volta o que o resumo já cobre", () => {
		const mensagens = Array.from({ length: 10 }, (_, i) => msg(i + 1, `turno ${i + 1}`));
		const p = planejarMemoria(mensagens, { texto: "já resumido", ate: 6 });

		expect(p.literais.map((m) => m.ordinal)).toEqual([7, 8, 9, 10]);
		expect(p.aResumir).toEqual([]);
		expect(p.resumirAte).toBe(6);
	});

	/**
	 * Um prompt caro é ruim; um prompt sem a pergunta é inútil. Entre os dois, a
	 * última mensagem entra.
	 */
	it("mantém a última mensagem mesmo que ela sozinha estoure o alvo", () => {
		const mensagens = [doTamanho(1, 100), doTamanho(2, TETO_DA_JANELA + 1_000)];
		const p = planejarMemoria(mensagens);

		expect(p.literais.map((m) => m.ordinal)).toEqual([2]);
		expect(p.aResumir.map((m) => m.ordinal)).toEqual([1]);
		expect(p.resumirAte).toBe(1);
	});

	it("ordena por ordinal, não pela ordem em que veio do banco", () => {
		const p = planejarMemoria([msg(3, "c"), msg(1, "a"), msg(2, "b")]);
		expect(p.literais.map((m) => m.ordinal)).toEqual([1, 2, 3]);
	});
});

describe("pedidoDeResumo", () => {
	/**
	 * O resumo novo substitui o antigo. Se o pedido não carregasse o anterior, a
	 * conversa esqueceria em camadas — e a camada que some primeiro é o começo,
	 * onde a cliente disse o que queria.
	 */
	it("leva o resumo anterior junto", () => {
		const p = pedidoDeResumo("Ela quer botox e prefere sábado.", [msg(9, "e na sexta?")]);
		expect(p).toContain("Ela quer botox e prefere sábado.");
		expect(p).toContain("e na sexta?");
	});

	it("não finge que existe resumo quando é a primeira vez", () => {
		const p = pedidoDeResumo("", [msg(1, "oi")]);
		expect(p).not.toContain("Resumo até agora");
	});

	it("identifica quem falou", () => {
		const p = pedidoDeResumo("", [msg(1, "oi"), msg(2, "já passei pra recepção", "humano")]);
		expect(p).toContain("Cliente: oi");
		expect(p).toContain("Recepção: já passei pra recepção");
	});

	/**
	 * O que o agente afirma nunca vira memória, e a trava é o material que ele
	 * recebe — não uma instrução dentro do pedido. Ele não tem agenda, cadastro
	 * nem acervo garantido: tudo que ele diz é eco da cliente, um "isso é com a
	 * recepção", ou invenção. Numa noite de ensaio a invenção foi um horário de
	 * sábado, o resumo anotou "foi confirmado que a clínica abre aos sábados", e
	 * daí em diante ela voltava sozinha em toda conversa daquela cliente.
	 */
	it("não deixa o que o agente afirmou virar memória", () => {
		const p = pedidoDeResumo("", [
			msg(1, "vocês abrem sábado?"),
			msg(2, "abrimos das 9h às 14h", "agente"),
		]);
		expect(p).toContain("vocês abrem sábado?");
		expect(p).not.toContain("9h às 14h");
	});

	it("a fala de uma pessoa continua valendo", () => {
		expect(falasQueViramMemoria([msg(1, "a", "cliente"), msg(2, "b", "humano")])).toHaveLength(2);
	});
});
