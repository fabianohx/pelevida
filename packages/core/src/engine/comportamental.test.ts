import { describe, expect, it } from "vitest";
import corpo from "./__fixtures__/risco.json" with { type: "json" };
import {
	avaliar,
	cicloDeCompra,
	type HistoricoDaCliente,
	loteDeRisco,
	mediana,
	montarPerfil,
} from "./comportamental";

const CORTE = corpo.corte;

interface Caso {
	id: string;
	entrada: {
		visitas: string[];
		compras: Array<{ dia: string; cents: number }>;
		situacoes: Record<string, number>;
	};
	esperado: {
		rec90: number;
		ant90: number;
		semVir: number | null;
		semComprar: number | null;
		valor12mCents: number;
		taxaFuro: number | null;
		cicloCompraDias: number | null;
		queda: number | null;
		valorEmRiscoCents: number | null;
		risco: boolean;
		sinal: string;
	};
}

const casos = corpo.casos as Caso[];

const historico = (c: Caso): HistoricoDaCliente => ({
	clientId: c.id,
	visitas: c.entrada.visitas,
	compras: c.entrada.compras,
	situacoes: c.entrada.situacoes,
});

/** Cada caso, recalculado do zero a partir da entrada crua. */
const recalculados = casos.map((c) => ({ caso: c, perfil: montarPerfil(historico(c), CORTE) }));

function perto(a: number | null, b: number | null, tolerancia = 1e-9): boolean {
	if (a === null || b === null) return a === b;
	return Math.abs(a - b) <= tolerancia;
}

describe("paridade com o protótipo, cliente a cliente", () => {
	/**
	 * O critério da tarefa. 1161 clientes reais, o perfil inteiro e o veredicto,
	 * congelados por `tools/regressao/congela-risco.py`.
	 *
	 * **Qualquer divergência é defeito do porte até prova em contrário.** O
	 * protótipo rodou sobre dois anos de dados reais e a clínica já confere os
	 * números dele.
	 */
	it("o corpo tem gente e sinal de verdade dentro", () => {
		expect(casos.length).toBeGreaterThan(1000);
		expect(casos.filter((c) => c.esperado.risco).length).toBeGreaterThan(10);
		expect(new Set(casos.map((c) => c.esperado.sinal))).toEqual(
			new Set(["", "Sumindo", "Não compra", "Os dois"]),
		);
	});

	const campos = [
		["rec90", (p: { rec90: number }) => p.rec90],
		["ant90", (p: { ant90: number }) => p.ant90],
		["semVir", (p: { semVir: number | null }) => p.semVir],
		["semComprar", (p: { semComprar: number | null }) => p.semComprar],
		["valor12mCents", (p: { valor12mCents: number }) => p.valor12mCents],
	] as const;

	for (const [nome, ler] of campos) {
		it(`${nome} bate em todos`, () => {
			const divergentes = recalculados
				// biome-ignore lint/suspicious/noExplicitAny: leitura genérica de campo
				.filter(({ caso, perfil }) => ler(perfil as any) !== (caso.esperado as any)[nome])
				.map(({ caso }) => caso.id);
			expect(divergentes).toEqual([]);
		});
	}

	it("taxaFuro bate em todos", () => {
		const divergentes = recalculados
			.filter(({ caso, perfil }) => !perto(perfil.taxaFuro, caso.esperado.taxaFuro))
			.map(({ caso }) => caso.id);
		expect(divergentes).toEqual([]);
	});

	it("cicloCompraDias bate em todos", () => {
		const divergentes = recalculados
			.filter(({ caso, perfil }) => !perto(perfil.cicloCompraDias, caso.esperado.cicloCompraDias))
			.map(({ caso }) => caso.id);
		expect(divergentes).toEqual([]);
	});

	it("queda bate em todos", () => {
		const divergentes = recalculados
			.filter(({ caso, perfil }) => !perto(perfil.queda, caso.esperado.queda))
			.map(({ caso }) => caso.id);
		expect(divergentes).toEqual([]);
	});

	it("valorEmRisco bate em todos, ao centavo", () => {
		const divergentes = recalculados
			.filter(
				({ caso, perfil }) => !perto(perfil.valorEmRiscoCents, caso.esperado.valorEmRiscoCents, 1),
			)
			.map(({ caso }) => caso.id);
		expect(divergentes).toEqual([]);
	});

	it("o sinal bate em todos", () => {
		const divergentes = recalculados
			.filter(({ caso, perfil }) => avaliar(perfil).sinal !== caso.esperado.sinal)
			.map(({ caso }) => caso.id);
		expect(divergentes).toEqual([]);
	});

	it("o conjunto de clientes em risco é idêntico", () => {
		/** O critério em uma linha: o mesmo conjunto sinalizado, não um parecido. */
		const nosso = new Set(
			recalculados.filter(({ perfil }) => avaliar(perfil).emRisco).map(({ caso }) => caso.id),
		);
		const doPython = new Set(casos.filter((c) => c.esperado.risco).map((c) => c.id));

		expect([...nosso].sort()).toEqual([...doPython].sort());
	});
});

describe("as duas armadilhas que a régua existe para evitar", () => {
	const semSituacoes = {};

	it("cliente de pacote com sessões em dias seguidos NÃO sinaliza queda", () => {
		/**
		 * O falso positivo exato que fez o protótipo ser reescrito. Pela régua
		 * antiga — intervalo mediano entre visitas — quem faz dez sessões em dez
		 * dias seguidos tem mediana de 1 dia, e qualquer pausa normal vira
		 * alarme. Pela régua de presença por trimestre, ela está estável.
		 */
		const visitas: string[] = [];
		/** Dez dias seguidos em cada trimestre: presença igual nos dois. */
		for (const inicio of ["2026-04-01", "2026-07-01"]) {
			for (let i = 0; i < 10; i++) {
				const d = new Date(`${inicio}T00:00:00Z`);
				d.setUTCDate(d.getUTCDate() + i);
				visitas.push(d.toISOString().slice(0, 10));
			}
		}

		const p = montarPerfil(
			{
				clientId: "pacote",
				visitas,
				compras: [{ dia: "2026-03-01", cents: 900_000 }],
				situacoes: semSituacoes,
			},
			CORTE,
		);

		const a = avaliar(p);
		expect(p.rec90).toBe(10);
		expect(p.ant90).toBe(10);
		expect(a.emQueda).toBe(false);
	});

	it("cliente vindo todo dia e sem comprar há 60 dias SINALIZA parada", () => {
		/**
		 * O sinal mais traiçoeiro: a agenda parece ótima e a receita parou. Ela
		 * está queimando pacote.
		 */
		const visitas: string[] = [];
		for (let i = 0; i < 60; i++) {
			const d = new Date(`${CORTE}T00:00:00Z`);
			d.setUTCDate(d.getUTCDate() - i);
			visitas.push(d.toISOString().slice(0, 10));
		}

		/** Comprava a cada 30 dias, e a última compra foi há 60. */
		const compras = [
			{ dia: recuar(CORTE, 150), cents: 400_000 },
			{ dia: recuar(CORTE, 120), cents: 400_000 },
			{ dia: recuar(CORTE, 90), cents: 400_000 },
			{ dia: recuar(CORTE, 60), cents: 400_000 },
		];

		const a = avaliar(
			montarPerfil({ clientId: "queimando", visitas, compras, situacoes: semSituacoes }, CORTE),
		);

		expect(a.parouDeComprar).toBe(true);
		expect(a.presente).toBe(true);
		expect(a.emRisco).toBe(true);
		expect(a.sinal).toBe("Não compra");
		expect(a.explicacao).toMatch(/60 dias sem comprar/);
	});

	it("quem sumiu há mais de 90 dias é reativação, não risco", () => {
		const a = avaliar(
			montarPerfil(
				{
					clientId: "sumiu",
					visitas: [recuar(CORTE, 200), recuar(CORTE, 210), recuar(CORTE, 220)],
					compras: [
						{ dia: recuar(CORTE, 300), cents: 400_000 },
						{ dia: recuar(CORTE, 270), cents: 400_000 },
						{ dia: recuar(CORTE, 240), cents: 400_000 },
					],
					situacoes: semSituacoes,
				},
				CORTE,
			),
		);

		expect(a.parouDeComprar).toBe(true);
		expect(a.presente).toBe(false);
		expect(a.emRisco).toBe(false);
		expect(a.explicacao).toMatch(/reativação, não de risco/);
	});
});

describe("detalhes que a paridade depende", () => {
	it("a mediana par é a média dos dois do meio, como no numpy", () => {
		/**
		 * Pegar o de baixo desloca o ciclo para menos, e o ciclo entra
		 * multiplicado por dois na régua de parada.
		 */
		expect(mediana([10, 20, 30, 40])).toBe(25);
		expect(mediana([10, 20, 30])).toBe(20);
		expect(mediana([])).toBeNull();
	});

	it("menos de três compras não é um ritmo", () => {
		expect(cicloDeCompra([{ dia: "2026-01-01", cents: 1 }])).toBeNull();
		expect(
			cicloDeCompra([
				{ dia: "2026-01-01", cents: 1 },
				{ dia: "2026-02-01", cents: 1 },
			]),
		).toBeNull();
	});

	it("duas compras no mesmo dia contam como uma para o ciclo", () => {
		expect(
			cicloDeCompra([
				{ dia: "2026-01-01", cents: 1 },
				{ dia: "2026-01-01", cents: 1 },
				{ dia: "2026-02-01", cents: 1 },
			]),
		).toBeNull();
	});

	it("a janela é aberta embaixo e fechada em cima", () => {
		/**
		 * Fechada dos dois lados contaria o dia da fronteira nas duas janelas, e
		 * a comparação entre trimestres passaria a somar 181 dias.
		 */
		const fronteira = recuar(CORTE, 90);
		const p = montarPerfil(
			{ clientId: "x", visitas: [fronteira], compras: [], situacoes: {} },
			CORTE,
		);
		expect(p.rec90).toBe(0);
		expect(p.ant90).toBe(1);
	});

	it("subir a frequência não gera valor em risco", () => {
		const p = montarPerfil(
			{
				clientId: "subiu",
				visitas: [recuar(CORTE, 10), recuar(CORTE, 20), recuar(CORTE, 100)],
				compras: [{ dia: recuar(CORTE, 10), cents: 500_000 }],
				situacoes: {},
			},
			CORTE,
		);
		expect((p.queda as number) > 0).toBe(true);
		expect(p.valorEmRiscoCents).toBe(0);
	});

	it("sem trimestre anterior, a queda é nula e não zero", () => {
		/** Quem não tinha presença antes não caiu, e cliente nova não entra na retenção. */
		const p = montarPerfil(
			{ clientId: "nova", visitas: [recuar(CORTE, 5)], compras: [], situacoes: {} },
			CORTE,
		);
		expect(p.queda).toBeNull();
		expect(p.valorEmRiscoCents).toBeNull();
	});
});

describe("o lote da noite", () => {
	it("vem ordenado pelo valor da cliente", () => {
		/**
		 * A fila tem cinco lugares e a clínica tem uma tarde. Ordenar por
		 * gravidade colocaria uma cliente de R$ 300 na frente de uma de R$ 8.000.
		 */
		const emRisco = recalculados.map(({ perfil }) => perfil).filter((p) => avaliar(p).emRisco);
		const lote = loteDeRisco(emRisco);

		for (let i = 1; i < lote.length; i++) {
			expect((lote[i - 1] as (typeof lote)[0]).perfil.valor12mCents).toBeGreaterThanOrEqual(
				(lote[i] as (typeof lote)[0]).perfil.valor12mCents,
			);
		}
	});

	it("o lote tem exatamente os clientes em risco do Python", () => {
		const lote = loteDeRisco(recalculados.map(({ perfil }) => perfil));
		const doPython = casos.filter((c) => c.esperado.risco).map((c) => c.id);
		expect(lote.map((a) => a.clientId).sort()).toEqual([...doPython].sort());
	});
});

function recuar(dia: string, dias: number): string {
	const d = new Date(`${dia}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - dias);
	return d.toISOString().slice(0, 10);
}
