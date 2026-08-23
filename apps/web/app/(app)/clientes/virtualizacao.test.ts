import { Virtualizer } from "@tanstack/virtual-core";
import { describe, expect, it } from "vitest";
import { ALTURA_DA_LINHA, FOLGA } from "./tabela";

/**
 * A virtualização, com o virtualizador de verdade e sem navegador.
 *
 * O `Virtualizer` do `virtual-core` é o mesmo que o `useVirtualizer` embrulha;
 * o que o React acrescenta é o ciclo de vida. Aqui ele recebe um elemento
 * falso e as mesmas medidas da tela, e responde às duas perguntas do critério:
 * quantas linhas existem no DOM, e a posição de uma linha muda quando alguém
 * rola.
 */

const JANELA = 720;
const TOTAL = 2_400;

function virtualizador(total = TOTAL) {
	/** Um "elemento" que só precisa existir: nada aqui mede DOM. */
	const elemento = {} as Element;
	let deslocamento = 0;

	const v = new Virtualizer<Element, Element>({
		count: total,
		getScrollElement: () => elemento,
		estimateSize: () => ALTURA_DA_LINHA,
		overscan: FOLGA,
		scrollToFn: () => {},
		observeElementRect: (_i, cb) => {
			cb({ width: 1200, height: JANELA });
		},
		observeElementOffset: (i, cb) => {
			i.scrollOffset = deslocamento;
			cb(deslocamento, false);
		},
	});
	v._didMount();
	v._willUpdate();

	return {
		v,
		rolarPara(px: number) {
			deslocamento = px;
			v._willUpdate();
			v.scrollOffset = px;
			v.calculateRange();
		},
	};
}

describe("duas mil e quatrocentas linhas", () => {
	/**
	 * O critério. Duas mil e quatrocentas linhas na memória, algumas dezenas no
	 * DOM — sem isso a tela trava numa clínica grande, que é justamente a
	 * clínica que precisa da grade.
	 */
	it("desenha algumas dezenas de linhas, não duas mil", () => {
		const { v } = virtualizador();
		const desenhadas = v.getVirtualItems().length;

		expect(desenhadas).toBeGreaterThan(0);
		/** Janela de 720px ÷ 44px = 17 linhas, mais a folga dos dois lados. */
		expect(desenhadas).toBeLessThanOrEqual(JANELA / ALTURA_DA_LINHA + FOLGA * 2 + 2);
		expect(desenhadas).toBeLessThan(TOTAL / 10);
	});

	/** A altura total é a conta exata: é o que dá o tamanho certo à barra. */
	it("a barra de rolagem tem o tamanho de todas as linhas", () => {
		const { v } = virtualizador();
		expect(v.getTotalSize()).toBe(TOTAL * ALTURA_DA_LINHA);
	});

	/**
	 * O pulo de rolagem. Com altura medida, a linha 500 estaria num lugar antes
	 * de ser desenhada e em outro depois — e a barra saltaria na mão de quem
	 * rola. Com altura fixa, a posição é a mesma antes e depois.
	 */
	it("a posição de uma linha não muda depois de rolar até ela", () => {
		const { v, rolarPara } = virtualizador();

		const previsto = 500 * ALTURA_DA_LINHA;
		rolarPara(previsto);

		const item = v.getVirtualItems().find((i) => i.index === 500);
		expect(item?.start).toBe(previsto);
		expect(item?.size).toBe(ALTURA_DA_LINHA);
	});

	it("rolar até o fim continua mostrando poucas linhas", () => {
		const { v, rolarPara } = virtualizador();
		rolarPara(TOTAL * ALTURA_DA_LINHA - JANELA);

		const itens = v.getVirtualItems();
		expect(itens.length).toBeLessThan(TOTAL / 10);
		expect(itens.at(-1)?.index).toBe(TOTAL - 1);
	});
});
