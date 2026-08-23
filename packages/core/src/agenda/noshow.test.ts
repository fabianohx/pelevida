import { describe, expect, it } from "vitest";
import corpo from "./__fixtures__/taxa-furo.json" with { type: "json" };
import {
	DO_PELEVIA_PARA_O_BELLE,
	fraseDaTaxa,
	MINIMO_PARA_CONFIAR,
	type SituacaoDoBelle,
	taxaConfiavel,
	taxaDeFuro,
	taxaDeFuroDoHistorico,
} from "./noshow";

describe("a conta", () => {
	it("furou metade dos horários", () => {
		expect(taxaDeFuro({ Atendido: 5, Falhou: 5 })).toEqual({ agendou: 10, furou: 5, taxa: 0.5 });
	});

	it("desmarcado e cancelado contam como furo", () => {
		/**
		 * Reprodução do protótipo, não concordância: quem desmarca com uma
		 * semana de antecedência liberou o horário. Separar os dois é melhoria,
		 * e melhoria não entra no commit da paridade.
		 */
		expect(taxaDeFuro({ Atendido: 1, Desmarcado: 1, Cancelado: 1 }).furou).toBe(2);
	});

	it("confirmado e marcado ficam fora do denominador", () => {
		/**
		 * São horários que ainda vão acontecer. Contá-los puniria quem tem
		 * agenda cheia à frente — quanto mais marcado, pior a taxa.
		 */
		const t = taxaDeFuro({ Atendido: 2, Falhou: 2, Confirmado: 10, Marcado: 5 });
		expect(t.agendou).toBe(4);
		expect(t.taxa).toBe(0.5);
	});

	it("sem histórico resolvido a taxa é nula, não zero", () => {
		/**
		 * Zero diz "nunca furou". Quem nunca marcou nada não mereceu o elogio,
		 * e desconhecido tratado como perfeito dá a uma cliente nova a
		 * confiança de uma cliente antiga.
		 */
		expect(taxaDeFuro({ Confirmado: 3 }).taxa).toBeNull();
		expect(taxaDeFuro({}).taxa).toBeNull();
	});

	it("nunca furou é zero de verdade", () => {
		expect(taxaDeFuro({ Atendido: 8 }).taxa).toBe(0);
	});

	it("situação que o Belle não usa é ignorada", () => {
		expect(taxaDeFuro({ Atendido: 2, Inventado: 99 }).agendou).toBe(2);
	});
});

describe("do vocabulário do Pelevia", () => {
	it("dá o mesmo número que a contagem do Belle", () => {
		const t = taxaDeFuroDoHistorico(["attended", "attended", "no_show", "cancelled", "confirmed"]);
		expect(t).toEqual({ agendou: 4, furou: 2, taxa: 0.5 });
	});

	it("toda situação do Pelevia tem tradução", () => {
		/**
		 * Um status novo sem tradução sumiria da conta em silêncio, e taxa que
		 * some em silêncio é pior que taxa errada: ninguém procura.
		 */
		const todas = [
			"scheduled",
			"confirmed",
			"attended",
			"no_show",
			"cancelled",
			"rescheduled",
		] as const;
		for (const s of todas) expect(DO_PELEVIA_PARA_O_BELLE[s]).toBeTruthy();
	});
});

describe("quando a taxa significa alguma coisa", () => {
	it("um horário desmarcado não faz de ninguém uma furona", () => {
		/**
		 * Taxa 1,00 com um horário só não é quem furou tudo — é quem a clínica
		 * ainda não conhece.
		 */
		const t = taxaDeFuro({ Desmarcado: 1 });
		expect(t.taxa).toBe(1);
		expect(taxaConfiavel(t)).toBe(false);
	});

	it("a partir do mínimo, vale", () => {
		const t = taxaDeFuro({ Atendido: 1, Falhou: MINIMO_PARA_CONFIAR - 1 });
		expect(t.agendou).toBe(MINIMO_PARA_CONFIAR);
		expect(taxaConfiavel(t)).toBe(true);
	});

	it("sem histórico não é confiável", () => {
		expect(taxaConfiavel(taxaDeFuro({}))).toBe(false);
	});
});

describe("a frase da tela", () => {
	it("mostra a conta, não só o percentual", () => {
		expect(fraseDaTaxa(taxaDeFuro({ Atendido: 6, Falhou: 2 }))).toBe("2 de 8 horários (25%)");
	});

	it("histórico curto vem com a ressalva junto", () => {
		expect(fraseDaTaxa(taxaDeFuro({ Desmarcado: 1 }))).toMatch(/curto demais/);
	});

	it("sem histórico não inventa número", () => {
		expect(fraseDaTaxa(taxaDeFuro({}))).toBe("Sem histórico de agendamento.");
	});
});

describe("paridade com o protótipo, sobre o export real do Belle", () => {
	/**
	 * O critério da tarefa. 1353 clientes reais, as contagens por situação de
	 * cada um e a taxa que `scripts/risco_queda.py` calculou — congeladas por
	 * `tools/regressao/congela-taxa-furo.py`, sem nome de pessoa.
	 *
	 * Não é um teste de exemplo: é o corpo inteiro, e é o que permite trocar o
	 * motor sem mudar o resultado no mesmo dia.
	 */
	interface Caso {
		id: string;
		status: Record<string, number>;
		noIndice: boolean;
		jaFoiAtendida: boolean;
		taxaFuro: number | null;
	}
	const casos = corpo.casos as Caso[];
	const noIndice = casos.filter((c) => c.noIndice);

	const divergentesEm = (taxaDe: (c: Caso) => number | null): string[] =>
		noIndice
			.filter((c) => {
				const nosso = taxaDe(c);
				if (c.taxaFuro === null || nosso === null) return c.taxaFuro !== nosso;
				return Math.abs(nosso - c.taxaFuro) > 1e-9;
			})
			.map((c) => c.id);

	it("o corpo de regressão tem gente de verdade dentro", () => {
		expect(casos.length).toBeGreaterThan(1000);
		expect(noIndice.length).toBeGreaterThan(1000);
		expect(noIndice.some((c) => c.taxaFuro === null)).toBe(true);
		expect(noIndice.some((c) => c.taxaFuro === 0)).toBe(true);
		expect(noIndice.some((c) => (c.taxaFuro ?? 0) > 0 && (c.taxaFuro ?? 0) < 1)).toBe(true);
	});

	it("nenhum cliente diverge do Python", () => {
		expect(divergentesEm((c) => taxaDeFuro(c.status).taxa)).toEqual([]);
	});

	it("a tradução do vocabulário fecha pelo caminho do Pelevia também", () => {
		/**
		 * Reconstrói o histórico de cada cliente em situações do Pelevia e
		 * refaz a conta pelo outro caminho. Se a tabela de-para estiver errada,
		 * é aqui que aparece.
		 */
		const inverso = Object.fromEntries(
			Object.entries(DO_PELEVIA_PARA_O_BELLE).map(([pelevia, belle]) => [belle, pelevia]),
		) as Record<SituacaoDoBelle, Parameters<typeof taxaDeFuroDoHistorico>[0][number]>;

		expect(
			divergentesEm(
				(c) =>
					taxaDeFuroDoHistorico(
						Object.entries(c.status).flatMap(([belle, n]) =>
							Array.from({ length: n }, () => inverso[belle as SituacaoDoBelle]),
						),
					).taxa,
			),
		).toEqual([]);
	});

	it("quem ficou de fora do índice do protótipo nunca foi atendida", () => {
		/**
		 * A fronteira da população, como fato testado e não como pulo
		 * silencioso. O índice do protótipo é "quem já veio ou já comprou";
		 * 203 pessoas aparecem na planilha só com horário desmarcado e nunca
		 * viraram cliente. Para elas o Python não dá uma taxa diferente — não
		 * dá taxa nenhuma, porque não há linha.
		 *
		 * A conta em TypeScript dá 1,00 para essas, e está certa: é a mesma
		 * fórmula. Quem decide se elas entram na régua é o motor, não a régua.
		 */
		const fora = casos.filter((c) => !c.noIndice);
		expect(fora.length).toBeGreaterThan(100);
		expect(fora.every((c) => !c.jaFoiAtendida)).toBe(true);

		/**
		 * E elas se dividem em dois grupos, os dois coerentes: quem tem
		 * histórico resolvido furou **tudo** — nunca foi atendida, então todo
		 * horário resolvido é furo, e a taxa é exatamente 1. Quem só tem
		 * horário futuro não tem taxa nenhuma.
		 */
		for (const c of fora) {
			const t = taxaDeFuro(c.status);
			expect(t.taxa).toBe(t.agendou > 0 ? 1 : null);
		}
	});

	it("todo mundo que já foi atendida está no índice", () => {
		expect(casos.filter((c) => c.jaFoiAtendida && !c.noIndice)).toEqual([]);
	});
});
