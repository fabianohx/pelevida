import { describe, expect, it } from "vitest";
import {
	estatisticasDaFicha,
	type FatosDaCliente,
	intervaloEntreVisitas,
	intervalosEntreVisitas,
	porQueUmaBarraSo,
	probabilidadeDeRetorno,
	taxaDeFalta,
	ticket,
	visitasPorMes,
} from "./estatisticas";

/**
 * As quatro estatísticas da ficha.
 *
 * O que os testes protegem não é a aritmética — é a **conta ao lado**. Um
 * número sem conta é um oráculo, e a clínica ou ignora ou confia demais.
 */

const VAZIA: FatosDaCliente = {
	visitas: [],
	gastoCents: 0,
	vendas: 0,
	agendamentos: 0,
	faltas: 0,
	probabilidadeDeRetorno: null,
	baseadaEmDadoLocal: false,
};

function fatos(p: Partial<FatosDaCliente>): FatosDaCliente {
	return { ...VAZIA, ...p };
}

describe("toda estatística mostra a conta", () => {
	it("as quatro têm conta, sempre — inclusive quando não há valor", () => {
		for (const e of estatisticasDaFicha(VAZIA)) {
			expect(e.conta.length).toBeGreaterThan(10);
		}
		const cheia = estatisticasDaFicha(
			fatos({
				visitas: ["2026-01-10", "2026-02-14", "2026-03-20", "2026-05-02"],
				gastoCents: 180_000,
				vendas: 3,
				agendamentos: 6,
				faltas: 1,
				probabilidadeDeRetorno: 0.38,
				baseadaEmDadoLocal: true,
			}),
		);
		for (const e of cheia) {
			expect(e.valor).not.toBeNull();
			expect(e.conta.length).toBeGreaterThan(10);
		}
	});

	it("são quatro: ticket, intervalo, chance de voltar e faltas", () => {
		expect(estatisticasDaFicha(VAZIA).map((e) => e.rotulo)).toEqual([
			"Ticket médio",
			"Intervalo entre visitas",
			"Chance de voltar",
			"Faltas",
		]);
	});
});

describe("ticket", () => {
	/**
	 * A armadilha do pacote: dez sessões numa venda. Dividir por visitas daria
	 * um décimo do ticket real, e a clínica decidiria preço em cima disso.
	 */
	it("divide por compras, não por visitas", () => {
		const t = ticket(
			fatos({
				gastoCents: 300_000,
				vendas: 2,
				visitas: Array.from({ length: 10 }, (_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`),
			}),
		);

		expect(t.valor).toContain("1.500,00");
		expect(t.conta).toContain("2 compras");
	});

	it("sem compra, diz que não comprou em vez de mostrar zero", () => {
		expect(ticket(VAZIA).valor).toBeNull();
		expect(ticket(VAZIA).conta).toMatch(/ainda não comprou/);
	});
});

describe("intervalo entre visitas", () => {
	it("calcula os intervalos consecutivos", () => {
		expect(intervalosEntreVisitas(["2026-01-01", "2026-01-31", "2026-03-02"])).toEqual([30, 30]);
	});

	it("mediana a partir de três visitas", () => {
		const e = intervaloEntreVisitas(
			fatos({ visitas: ["2026-01-01", "2026-01-31", "2026-03-02", "2026-06-30"] }),
		);
		expect(e.valor).toBe("30 dias");
		expect(e.conta).toContain("mediana de 3 intervalos");
	});

	/** Duas visitas dão um número, não uma régua — e a tela diz isso. */
	it("com duas visitas mostra o intervalo na explicação e recusa o valor", () => {
		const e = intervaloEntreVisitas(fatos({ visitas: ["2026-01-01", "2026-01-31"] }));
		expect(e.valor).toBeNull();
		expect(e.conta).toContain("30 dias");
		expect(e.conta).toMatch(/não é um padrão/);
	});

	it("uma visita não dá intervalo nenhum", () => {
		const e = intervaloEntreVisitas(fatos({ visitas: ["2026-01-01"] }));
		expect(e.valor).toBeNull();
	});

	/** Mediana e não média: o encaixe de emergência não pode mover a régua. */
	it("um intervalo esquisito não move a mediana", () => {
		const normal = intervaloEntreVisitas(
			fatos({ visitas: ["2026-01-01", "2026-01-31", "2026-03-02", "2026-04-01"] }),
		);
		const comEncaixe = intervaloEntreVisitas(
			fatos({ visitas: ["2026-01-01", "2026-01-02", "2026-01-31", "2026-03-02", "2026-04-01"] }),
		);
		expect(normal.valor).toBe("30 dias");
		expect(comEncaixe.valor).toBe("30 dias");
	});
});

describe("chance de voltar", () => {
	/** **Sempre** estimativa. Nunca vira promessa, nem com dado local. */
	it("é rotulada como estimativa nos dois casos", () => {
		expect(probabilidadeDeRetorno(fatos({ probabilidadeDeRetorno: 0.4 })).estimativa).toBe(true);
		expect(
			probabilidadeDeRetorno(fatos({ probabilidadeDeRetorno: 0.4, baseadaEmDadoLocal: true }))
				.estimativa,
		).toBe(true);
	});

	/**
	 * A origem faz parte da conta: prior do setor e trezentas mensagens desta
	 * clínica merecem confiança diferente, e a tela não pode apresentá-los igual.
	 */
	it("diz de onde veio o número", () => {
		expect(probabilidadeDeRetorno(fatos({ probabilidadeDeRetorno: 0.4 })).conta).toMatch(
			/média do setor/,
		);
		expect(
			probabilidadeDeRetorno(fatos({ probabilidadeDeRetorno: 0.4, baseadaEmDadoLocal: true }))
				.conta,
		).toMatch(/esta clínica já respondeu/);
	});

	it("nunca promete", () => {
		for (const local of [true, false]) {
			const e = probabilidadeDeRetorno(
				fatos({ probabilidadeDeRetorno: 0.95, baseadaEmDadoLocal: local }),
			);
			expect(`${e.valor} ${e.conta}`).not.toMatch(/garant|certeza|com certeza|vai voltar/i);
		}
	});
});

describe("faltas", () => {
	it("mostra a fração inteira, não só o percentual", () => {
		const e = taxaDeFalta(fatos({ agendamentos: 8, faltas: 2 }));
		expect(e.valor).toBe("25%");
		expect(e.conta).toBe("2 faltas em 8 horários marcados");
	});

	it("sem horário marcado, não inventa 0%", () => {
		expect(taxaDeFalta(VAZIA).valor).toBeNull();
	});

	it("concorda no singular", () => {
		expect(taxaDeFalta(fatos({ agendamentos: 1, faltas: 1 })).conta).toBe(
			"1 falta em 1 horário marcado",
		);
	});
});

describe("o gráfico de visitas", () => {
	/**
	 * Mês vazio entra com zero. Um gráfico que pula de março para setembro
	 * desenha uma linha suave sobre cinco meses de ausência — e a ausência é o
	 * que a tela precisa mostrar.
	 */
	it("preenche os meses sem visita", () => {
		expect(visitasPorMes(["2026-01-15", "2026-04-02"])).toEqual([
			{ mes: "2026-01", visitas: 1 },
			{ mes: "2026-02", visitas: 0 },
			{ mes: "2026-03", visitas: 0 },
			{ mes: "2026-04", visitas: 1 },
		]);
	});

	it("atravessa a virada do ano", () => {
		const barras = visitasPorMes(["2025-11-10", "2026-02-03"]);
		expect(barras.map((b) => b.mes)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
	});

	it("soma as visitas do mesmo mês", () => {
		expect(visitasPorMes(["2026-01-05", "2026-01-20"])).toEqual([{ mes: "2026-01", visitas: 2 }]);
	});
});

describe("o estado vazio ensina", () => {
	/**
	 * O critério: com uma visita, a tela diz **por que** aquilo é o problema.
	 * A cliente de uma visita é a que a clínica perde sem perceber, porque não
	 * há padrão nenhum para notar quebrado.
	 */
	it("com uma visita, explica o problema em vez de esconder o gráfico", () => {
		const texto = porQueUmaBarraSo(["2026-01-10"]);
		expect(texto).toBeTruthy();
		expect(texto).toMatch(/uma visita|Uma visita/i);
		expect(texto).toMatch(/intervalo/);
		expect(texto).toMatch(/some sem ninguém perceber|não há padrão para quebrar/);
	});

	it("com nenhuma visita também explica", () => {
		expect(porQueUmaBarraSo([])).toMatch(/nunca veio/);
	});

	it("com duas visitas avisa que ainda não é régua", () => {
		expect(porQueUmaBarraSo(["2026-01-01", "2026-02-01"])).toMatch(/um intervalo só/);
	});

	/** Com histórico, o gráfico se explica sozinho e o texto some. */
	it("com três visitas o texto some", () => {
		expect(porQueUmaBarraSo(["2026-01-01", "2026-02-01", "2026-03-01"])).toBeNull();
	});
});
