import { describe, expect, it } from "vitest";
import type { FatosDoMes } from "./fatos";
import {
	explicado,
	narrarMes,
	nomeDoMes,
	numerosDaNarrativa,
	semNumeroInventado,
} from "./narrativa";

/**
 * A narrativa do mês.
 *
 * A regra que organiza tudo: nomear a causa, não o delta. "A receita caiu 12%"
 * faz a dona olhar o gráfico; "oito clientes de plano não renovaram" faz ela
 * pegar o telefone.
 */

const BASE: FatosDoMes = {
	mes: "2026-07",
	receitaCents: 8_800_00,
	receitaAnteriorCents: 10_000_00,
	vendas: 40,
	vendasAnteriores: 48,
	atendimentos: 90,
	atendimentosAnteriores: 100,
	causas: [],
	mensagensEnviadas: 0,
	mensagensRespondidas: 0,
	receitaAtribuidaCents: 0,
};

function fatos(p: Partial<FatosDoMes>): FatosDoMes {
	return { ...BASE, ...p };
}

const texto = (f: FatosDoMes) =>
	narrarMes(f)
		.frases.map((x) => x.texto)
		.join(" ");

describe("nomeia a causa, não o delta", () => {
	/** O critério, literal. */
	it("diz quantos clientes de plano não renovaram, não a variação percentual", () => {
		const t = texto(
			fatos({
				causas: [{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -1_000_00 }],
			}),
		);

		expect(t).toContain("8 clientes de plano não renovaram");
		expect(t).not.toMatch(/\d+%/);
	});

	it("nenhuma frase usa percentual como explicação", () => {
		const n = narrarMes(
			fatos({
				causas: [
					{ especie: "cliente_sumiu", quantidade: 5, efeitoCents: -800_00 },
					{ especie: "ticket", quantidade: 0, efeitoCents: -400_00 },
				],
			}),
		);

		for (const f of n.frases) expect(f.texto).not.toMatch(/%/);
	});

	it("ordena as causas pela maior primeiro", () => {
		const t = texto(
			fatos({
				causas: [
					{ especie: "ticket", quantidade: 0, efeitoCents: -100_00 },
					{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -900_00 },
				],
			}),
		);

		expect(t.indexOf("plano não renovaram")).toBeLessThan(t.indexOf("valor médio"));
	});

	/**
	 * Listar um ganho dentro da explicação de uma queda confunde: a leitora
	 * soma os dois e a conta não fecha com o que ela vê no topo.
	 */
	it("numa queda, só lista o que empurrou para baixo", () => {
		const t = texto(
			fatos({
				causas: [
					{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -1_000_00 },
					{ especie: "cliente_novo", quantidade: 3, efeitoCents: 400_00 },
				],
			}),
		);

		expect(t).toContain("plano não renovaram");
		expect(t).not.toContain("clientes novas");
	});

	/** Sem causa identificada, diz isso. Explicação errada é pior que nenhuma. */
	it("sem causa, admite em vez de inventar", () => {
		const t = texto(fatos({ causas: [] }));
		expect(t).toMatch(/espalhada|espalhados/);
	});

	/**
	 * O resto não explicado aparece. Sem ele, três causas somando oito mil
	 * parecem explicar uma queda de doze — e a clínica resolve as três e não
	 * entende por que o mês seguinte não voltou.
	 */
	it("mostra quanto da diferença ficou sem explicação", () => {
		const t = texto(
			fatos({
				receitaCents: 8_800_00,
				receitaAnteriorCents: 10_000_00,
				causas: [{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -800_00 }],
			}),
		);

		expect(t).toContain("800,00");
		expect(t).toContain("400,00");
		expect(t).toMatch(/espalhados/);
	});

	/**
	 * O resto pode apontar para o outro lado.
	 *
	 * Sete clientes novas trouxeram R$ 5.430,00 e o mês só subiu R$ 1.800,00:
	 * alguma coisa caiu R$ 3.630,00 em silêncio. A frase única dizia "explicam
	 * R$ 5.430,00 da diferença; os outros R$ 3.630,00 estão espalhados" — que
	 * afirma uma soma que não fecha, porque `reais` imprime o módulo. Quem lê é
	 * a dona conferindo a conta, e ela confere.
	 */
	it("quando as causas passam da diferença, diz que o resto vai para o outro lado", () => {
		const t = texto(
			fatos({
				receitaCents: 5_430_00,
				receitaAnteriorCents: 3_630_00,
				causas: [{ especie: "cliente_novo", quantidade: 7, efeitoCents: 5_430_00 }],
			}),
		);

		expect(t).toContain("sentido contrário");
		expect(t).not.toMatch(/explicam .* da diferença/);
	});

	it("quando as causas explicam tudo, não sobra frase de resto", () => {
		const t = texto(
			fatos({
				receitaCents: 9_000_00,
				receitaAnteriorCents: 10_000_00,
				causas: [{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -1_000_00 }],
			}),
		);

		expect(t).not.toMatch(/estão espalhados/);
	});

	it("mês igual ao anterior é dito como igual", () => {
		const t = texto(fatos({ receitaCents: 10_000_00, receitaAnteriorCents: 10_000_00 }));
		expect(t).toMatch(/ficou igual/);
	});

	it("mês de crescimento também nomeia a causa", () => {
		const t = texto(
			fatos({
				receitaCents: 12_000_00,
				receitaAnteriorCents: 10_000_00,
				causas: [{ especie: "cliente_novo", quantidade: 6, efeitoCents: 2_000_00 }],
			}),
		);
		expect(t).toContain("6 clientes novas");
	});
});

describe("toda estimativa carrega o rótulo", () => {
	/**
	 * O critério. A atribuição de receita a mensagem é a métrica mais fácil de
	 * usar para justificar a mensalidade, e é exatamente por isso que ela
	 * precisa da palavra.
	 */
	it("a receita atribuída é rotulada nas duas formas: no campo e no texto", () => {
		const n = narrarMes(
			fatos({ mensagensEnviadas: 40, mensagensRespondidas: 9, receitaAtribuidaCents: 3_000_00 }),
		);

		const atribuicao = n.frases.find((f) => f.estimativa);
		expect(atribuicao).toBeDefined();
		expect(atribuicao?.texto).toMatch(/[Ee]stimativa/);
	});

	it("não promete e não afirma causa", () => {
		const n = narrarMes(
			fatos({ mensagensEnviadas: 40, mensagensRespondidas: 9, receitaAtribuidaCents: 3_000_00 }),
		);

		for (const f of n.frases) {
			expect(f.texto).not.toMatch(/garant|com certeza|graças ao|por causa do sistema/i);
		}
	});

	it("nenhum número calculado é apresentado como estimativa", () => {
		const n = narrarMes(
			fatos({
				causas: [{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -1_000_00 }],
			}),
		);
		const causa = n.frases.find((f) => f.texto.includes("plano não renovaram"));
		expect(causa?.estimativa).toBe(false);
	});

	it("sem mensagem no mês, não há frase de atribuição", () => {
		const n = narrarMes(fatos({ mensagensEnviadas: 0 }));
		expect(n.frases.some((f) => f.estimativa)).toBe(false);
	});
});

describe("nenhum número inventado", () => {
	/**
	 * O guarda existe porque a narrativa é o lugar mais tentador do sistema para
	 * pedir ajuda a um modelo — e o lugar em que um número inventado é mais
	 * difícil de notar, porque a frase soa bem.
	 */
	it("todo número do texto está entre os calculados", () => {
		const n = narrarMes(
			fatos({
				causas: [
					{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -800_00 },
					{ especie: "cliente_sumiu", quantidade: 3, efeitoCents: -200_00 },
				],
				mensagensEnviadas: 40,
				mensagensRespondidas: 9,
				receitaAtribuidaCents: 3_000_00,
			}),
		);

		const permitidos = [...numerosDaNarrativa(n), 2026, 7];
		for (const f of n.frases) {
			expect(semNumeroInventado(f.texto, permitidos)).toBe(true);
		}
	});

	it("reprova um número que não foi calculado", () => {
		expect(semNumeroInventado("A receita subiu R$ 4.000,00.", [100_00])).toBe(false);
	});

	it("aceita o mesmo número escrito em reais", () => {
		expect(semNumeroInventado("R$ 1.234,00", [123_400])).toBe(true);
	});

	it("texto sem número passa", () => {
		expect(semNumeroInventado("O mês foi tranquilo.", [])).toBe(true);
	});
});

describe("detalhes", () => {
	it("o mês vira nome em português", () => {
		expect(nomeDoMes("2026-07")).toBe("julho de 2026");
		expect(nomeDoMes("2026-03")).toBe("março de 2026");
	});

	it("concorda no singular", () => {
		const t = texto(
			fatos({
				causas: [{ especie: "plano_nao_renovado", quantidade: 1, efeitoCents: -100_00 }],
				mensagensEnviadas: 1,
				mensagensRespondidas: 1,
				receitaAtribuidaCents: 100_00,
			}),
		);

		expect(t).toContain("1 cliente de plano não renovou");
		expect(t).toContain("1 mensagem");
		expect(t).toContain("foi respondida");
	});

	it("soma o efeito das causas", () => {
		expect(
			explicado([
				{ especie: "ticket", quantidade: 0, efeitoCents: -100 },
				{ especie: "volume", quantidade: 2, efeitoCents: -200 },
			]),
		).toBe(-300);
	});

	it("no máximo três causas, para a frase caber na cabeça", () => {
		const n = narrarMes(
			fatos({
				causas: [
					{ especie: "plano_nao_renovado", quantidade: 8, efeitoCents: -500_00 },
					{ especie: "cliente_sumiu", quantidade: 4, efeitoCents: -300_00 },
					{ especie: "ticket", quantidade: 0, efeitoCents: -200_00 },
					{ especie: "volume", quantidade: 10, efeitoCents: -100_00 },
				],
			}),
		);

		const causas = n.frases.filter(
			(f) => f.texto.includes("a menos") || f.texto.includes("não renovaram"),
		);
		expect(causas.length).toBeLessThanOrEqual(3);
	});
});
