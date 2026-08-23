import { describe, expect, it } from "vitest";
import {
	type ClinicaNaFila,
	clinicasNaVez,
	fraseDaNoiteInteira,
	HORA_DA_VARREDURA,
	type LoteDaNoite,
	porShard,
	rodarNoite,
} from "./agenda-noturna";

/**
 * O agendador da noite.
 *
 * Duas coisas que só aparecem em teste: a clínica de Manaus roda uma hora
 * depois da de São Paulo, e um shard fora não pode fazer o Radar amanhecer
 * vazio na frota inteira — um Radar vazio parece "não havia nada", não "não
 * rodou".
 */

function clinica(p: Partial<ClinicaNaFila> & { tenantId: string }): ClinicaNaFila {
	return {
		fuso: "America/Sao_Paulo",
		datasourceId: "shard-a",
		ultimaVarredura: null,
		...p,
	};
}

/** 3h em São Paulo (UTC-3) é 06:00Z; em Manaus (UTC-4) é 07:00Z. */
const TRES_EM_SP = new Date("2026-08-24T06:00:00Z");
const TRES_EM_MANAUS = new Date("2026-08-24T07:00:00Z");

describe("três da manhã é da clínica, não do servidor", () => {
	/**
	 * Rio Branco e Fortaleza têm três horas de diferença. Mandar mensagem às 6h
	 * da manhã de uma delas é o tipo de erro que a cliente lembra.
	 */
	it("São Paulo roda às 06:00Z e Manaus não", () => {
		const fila = [
			clinica({ tenantId: "sp", fuso: "America/Sao_Paulo" }),
			clinica({ tenantId: "manaus", fuso: "America/Manaus" }),
		];

		expect(clinicasNaVez(fila, TRES_EM_SP).map((c) => c.tenantId)).toEqual(["sp"]);
		expect(clinicasNaVez(fila, TRES_EM_MANAUS).map((c) => c.tenantId)).toEqual(["manaus"]);
	});

	it("fora da hora, ninguém roda", () => {
		const fila = [clinica({ tenantId: "sp" })];
		expect(clinicasNaVez(fila, new Date("2026-08-24T12:00:00Z"))).toEqual([]);
	});

	it("a hora é a mesma para todo mundo, no fuso de cada uma", () => {
		expect(HORA_DA_VARREDURA).toBe(3);
	});
});

describe("não roda duas vezes na mesma noite", () => {
	/**
	 * É o que torna seguro rodar o agendador de dez em dez minutos — e o que o
	 * faz recuperar de uma queda sozinho, em vez de pular a noite inteira porque
	 * o processo estava fora exatamente às 3h.
	 */
	it("quem já rodou hoje fica de fora", () => {
		const fila = [clinica({ tenantId: "sp", ultimaVarredura: new Date("2026-08-24T06:05:00Z") })];
		expect(clinicasNaVez(fila, new Date("2026-08-24T06:20:00Z"))).toEqual([]);
	});

	it("quem rodou ontem entra hoje", () => {
		const fila = [clinica({ tenantId: "sp", ultimaVarredura: new Date("2026-08-23T06:05:00Z") })];
		expect(clinicasNaVez(fila, TRES_EM_SP)).toHaveLength(1);
	});

	/** "Hoje" é o dia **local** da clínica, senão a virada do dia erra por fuso. */
	it("o dia é o local da clínica", () => {
		const fila = [
			clinica({
				tenantId: "manaus",
				fuso: "America/Manaus",
				/** 03:05 de 24/08 em Manaus. */
				ultimaVarredura: new Date("2026-08-24T07:05:00Z"),
			}),
		];
		expect(clinicasNaVez(fila, new Date("2026-08-24T07:30:00Z"))).toEqual([]);
	});

	it("quem nunca rodou entra", () => {
		expect(clinicasNaVez([clinica({ tenantId: "nova" })], TRES_EM_SP)).toHaveLength(1);
	});
});

describe("escalonado por shard", () => {
	/**
	 * O gargalo é o banco: trinta clínicas do mesmo shard rodando juntas
	 * derrubam esse shard enquanto os outros ficam ociosos.
	 */
	it("agrupa por shard", () => {
		const lotes = porShard([
			clinica({ tenantId: "a1", datasourceId: "shard-a" }),
			clinica({ tenantId: "b1", datasourceId: "shard-b" }),
			clinica({ tenantId: "a2", datasourceId: "shard-a" }),
		]);

		expect(lotes.map((l) => l.datasourceId)).toEqual(["shard-a", "shard-b"]);
		expect(lotes[0]?.clinicas.map((c) => c.tenantId)).toEqual(["a1", "a2"]);
	});

	it("a ordem é estável entre noites", () => {
		const uma = porShard([
			clinica({ tenantId: "z" }),
			clinica({ tenantId: "a" }),
			clinica({ tenantId: "m" }),
		]);
		const outra = porShard([
			clinica({ tenantId: "m" }),
			clinica({ tenantId: "z" }),
			clinica({ tenantId: "a" }),
		]);

		expect(uma).toEqual(outra);
	});

	it("lista vazia dá zero lotes", () => {
		expect(porShard([])).toEqual([]);
	});
});

describe("o isolamento", () => {
	const lotes: LoteDaNoite[] = [
		{
			datasourceId: "shard-a",
			clinicas: [clinica({ tenantId: "a1" }), clinica({ tenantId: "a2" })],
		},
		{
			datasourceId: "shard-b",
			clinicas: [clinica({ tenantId: "b1", datasourceId: "shard-b" })],
		},
	];

	/**
	 * Um documento estranho no acervo de uma clínica não pode custar a noite de
	 * trinta.
	 */
	it("clínica que estoura não derruba as outras do shard", async () => {
		const r = await rodarNoite(lotes, async (c) => {
			if (c.tenantId === "a1") throw new Error("acervo estranho");
		});

		expect(r.rodaram).toBe(2);
		expect(r.falharam).toBe(1);
		expect(r.resultados.find((x) => x.tenantId === "a1")).toMatchObject({ ok: false });
		expect(r.resultados.find((x) => x.tenantId === "a2")).toMatchObject({ ok: true });
	});

	it("o erro de cada clínica fica registrado com o motivo", async () => {
		const r = await rodarNoite(lotes, async (c) => {
			if (c.tenantId === "b1") throw new Error("conexão recusada");
		});

		const b1 = r.resultados.find((x) => x.tenantId === "b1");
		expect(b1?.ok).toBe(false);
		expect(b1?.ok === false && b1.erro).toBe("conexão recusada");
	});

	it("todas as clínicas rodam quando nada falha", async () => {
		const rodadas: string[] = [];
		const r = await rodarNoite(lotes, async (c) => {
			rodadas.push(c.tenantId);
		});

		expect(rodadas.sort()).toEqual(["a1", "a2", "b1"]);
		expect(r.falharam).toBe(0);
		expect(r.shardsFora).toEqual([]);
	});

	/** Dentro do shard é sequencial: o banco é o gargalo. */
	it("dentro de um shard roda uma de cada vez", async () => {
		let simultaneas = 0;
		let pico = 0;

		await rodarNoite([lotes[0] as LoteDaNoite], async () => {
			simultaneas += 1;
			pico = Math.max(pico, simultaneas);
			await new Promise((r) => setTimeout(r, 5));
			simultaneas -= 1;
		});

		expect(pico).toBe(1);
	});

	/** Entre shards é paralelo: a frota inteira, sem afundar nenhuma parte. */
	it("shards diferentes rodam ao mesmo tempo", async () => {
		const ordem: string[] = [];

		await rodarNoite(lotes, async (c) => {
			ordem.push(`inicio:${c.tenantId}`);
			await new Promise((r) => setTimeout(r, 5));
			ordem.push(`fim:${c.tenantId}`);
		});

		/** b1 começa antes de a2 terminar — não estava esperando o shard-a. */
		expect(ordem.indexOf("inicio:b1")).toBeLessThan(ordem.indexOf("fim:a2"));
	});
});

describe("a frase da noite", () => {
	it("diz o que aconteceu, inclusive o que não rodou", () => {
		const frase = fraseDaNoiteInteira({
			rodaram: 12,
			falharam: 2,
			shardsFora: ["shard-c"],
			resultados: [],
		});

		expect(frase).toContain("12 clínicas varridas");
		expect(frase).toContain("2 com erro");
		expect(frase).toContain("shard-c");
	});

	it("noite limpa é uma frase curta", () => {
		expect(fraseDaNoiteInteira({ rodaram: 1, falharam: 0, shardsFora: [], resultados: [] })).toBe(
			"1 clínica varrida.",
		);
	});
});
