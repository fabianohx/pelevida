import { describe, expect, it } from "vitest";
import {
	origemDoIntervalo,
	precisaDeRevisao,
	quantosParaRevisar,
	SERVICOS_DE_PARTIDA,
} from "./servicos";

/**
 * O catálogo de partida.
 *
 * O intervalo de retorno é a parte delicada: é ele que o motor usa para saber
 * quem está atrasada. Número errado vira mensagem na hora errada, e mensagem na
 * hora errada ensina a cliente a ignorar a clínica.
 */

describe("o catálogo de partida", () => {
	it("tem serviço suficiente para a primeira tela fazer sentido", () => {
		expect(SERVICOS_DE_PARTIDA.length).toBeGreaterThanOrEqual(12);
	});

	it("não há nome repetido", () => {
		const nomes = SERVICOS_DE_PARTIDA.map((s) => s.nome);
		expect(new Set(nomes).size).toBe(nomes.length);
	});

	it("toda duração é positiva e todo intervalo é positivo ou nulo", () => {
		for (const s of SERVICOS_DE_PARTIDA) {
			expect(s.duracaoMinutos).toBeGreaterThan(0);
			if (s.intervaloDeRetornoDias !== null) {
				expect(s.intervaloDeRetornoDias).toBeGreaterThan(0);
			}
		}
	});

	/**
	 * Depilação e criolipólise não aparecem na tela de bloqueio nem em mensagem
	 * automática. Errar para o lado permissivo aqui é o erro caro.
	 */
	it("os procedimentos íntimos entram como sensíveis", () => {
		const sensiveis = SERVICOS_DE_PARTIDA.filter((s) => s.privacidade === "sensitive").map(
			(s) => s.nome,
		);
		expect(sensiveis).toContain("Depilação a laser");
		expect(sensiveis).toContain("Toxina botulínica");
		expect(sensiveis).toContain("Criolipólise");
	});
});

describe("tudo que o sistema chutou entra marcado", () => {
	/** O critério: nenhum serviço de partida chega como decisão da clínica. */
	it("nenhum vem com fonte 'clinic' tendo intervalo", () => {
		for (const s of SERVICOS_DE_PARTIDA) {
			if (s.fonteDoIntervalo === "clinic") expect(s.intervaloDeRetornoDias).toBeNull();
		}
	});

	it("todo serviço com ciclo precisa de revisão", () => {
		for (const s of SERVICOS_DE_PARTIDA) {
			if (s.intervaloDeRetornoDias !== null) expect(precisaDeRevisao(s)).toBe(true);
		}
	});

	it("a tela sabe quantos faltam revisar", () => {
		const n = quantosParaRevisar(SERVICOS_DE_PARTIDA);
		expect(n).toBeGreaterThan(0);
		expect(n).toBe(SERVICOS_DE_PARTIDA.filter((s) => s.intervaloDeRetornoDias !== null).length);
	});
});

describe("a frase da revisão", () => {
	/** Sem ela a clínica vê "120 dias" e não sabe se pode mudar. */
	it("distingue o que é do procedimento do que é hábito", () => {
		const toxina = SERVICOS_DE_PARTIDA.find((s) => s.nome === "Toxina botulínica");
		const limpeza = SERVICOS_DE_PARTIDA.find((s) => s.nome === "Limpeza de pele");

		expect(origemDoIntervalo(toxina as (typeof SERVICOS_DE_PARTIDA)[number])).toMatch(
			/próprio procedimento/,
		);
		expect(origemDoIntervalo(limpeza as (typeof SERVICOS_DE_PARTIDA)[number])).toMatch(
			/hábito de mercado/,
		);
	});

	it("sem ciclo, diz que o motor não cobra volta", () => {
		const avaliacao = SERVICOS_DE_PARTIDA.find((s) => s.nome === "Avaliação");
		expect(origemDoIntervalo(avaliacao as (typeof SERVICOS_DE_PARTIDA)[number])).toMatch(
			/não cobra volta/,
		);
	});

	it("toda frase traz o número quando ele existe", () => {
		for (const s of SERVICOS_DE_PARTIDA) {
			if (s.intervaloDeRetornoDias !== null) {
				expect(origemDoIntervalo(s)).toContain(String(s.intervaloDeRetornoDias));
			}
		}
	});
});
