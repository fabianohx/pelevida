import type { AgentRunResult, LlmProvider, UsoDoModelo } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import {
	assertPodeConceder,
	avaliarChamada,
	CAPABILITIES,
	CapacidadeDesconhecidaError,
	CapacidadeNaoConcedivelError,
	concedivelPorTenant,
	ferramentasDe,
	TODAS_AS_CAPACIDADES,
} from "./capability";
import {
	type AgenteEmExecucao,
	executarAgente,
	type PortasDoRuntime,
	type RegistroDeExecucao,
} from "./runtime";

describe("o catálogo de capacidades", () => {
	it("NÃO tem `message.send`, e a ausência é o desenho", () => {
		/**
		 * O agente redige; quem decide se sai é o roteamento e o guarda-corpo.
		 * Uma capacidade de envio seria o parâmetro de bypass que a regra 4 diz
		 * não existir.
		 */
		expect(TODAS_AS_CAPACIDADES).not.toContain("message.send");
		expect(Object.keys(CAPABILITIES).some((c) => c.includes("send"))).toBe(false);
	});

	it.each(["finance.read", "payment.act", "clinical.read", "complaint.reply"] as const)(
		"%s nunca é concedível a agente da clínica",
		(c) => {
			// Decisão 10: dinheiro, resultado clínico e reclamação são sempre de
			// uma pessoa — em qualquer quantidade de aprovações.
			expect(concedivelPorTenant(c)).toBe(false);
			expect(() => assertPodeConceder("tenant", c)).toThrow(CapacidadeNaoConcedivelError);
			expect(() => assertPodeConceder("builtin", c)).not.toThrow();
		},
	);

	it("toda capacidade não concedível explica por quê", () => {
		// A tela mostra desabilitado com o motivo, nunca escondido: clínica que
		// não vê o trilho supõe que não existe.
		for (const [nome, def] of Object.entries(CAPABILITIES)) {
			if (!def.tenantGrantable) {
				expect(def.porqueNao, `${nome} sem justificativa`).toBeTruthy();
			}
		}
	});

	it("capacidade inventada é recusada", () => {
		expect(() => assertPodeConceder("tenant", "banco.transferir")).toThrow(
			CapacidadeDesconhecidaError,
		);
		expect(() => assertPodeConceder("builtin", "qualquer.coisa")).toThrow(
			CapacidadeDesconhecidaError,
		);
	});
});

describe("avaliação de uma chamada", () => {
	it("concedida e permitida passa", () => {
		expect(avaliarChamada("tenant", ["agenda.read"], "agenda.read")).toMatchObject({
			permitted: true,
		});
	});

	it("não concedida é recusada mesmo sendo concedível", () => {
		expect(avaliarChamada("tenant", ["agenda.read"], "client.read")).toMatchObject({
			permitted: false,
		});
	});

	it("concedida no banco mas proibida pelo catálogo continua recusada", () => {
		/**
		 * Cenário real: alguém escreve direto na tabela `agent_capabilities`. O
		 * catálogo é a autoridade, não a linha do banco.
		 */
		const v = avaliarChamada("tenant", ["clinical.read"], "clinical.read");
		expect(v.permitted).toBe(false);
		expect(v.motivo).toMatch(/Prontuário/);
	});

	it("agente embutido com a capacidade concedida passa", () => {
		expect(avaliarChamada("builtin", ["clinical.read"], "clinical.read").permitted).toBe(true);
	});

	it("a lista de ferramentas do modelo não inclui o proibido", () => {
		const f = ferramentasDe("tenant", ["agenda.read", "clinical.read", "finance.read"]);
		expect(f.map((x) => x.name)).toEqual(["agenda.read"]);
	});
});

// ── runtime ────────────────────────────────────────────────────────────

const uso = (over: Partial<UsoDoModelo> = {}): UsoDoModelo => ({
	tokensIn: 100,
	tokensOut: 100,
	tokensCacheRead: 0,
	tokensCacheWrite: 0,
	costCents: 1,
	model: "m",
	...over,
});

function ambiente(respostas: AgentRunResult[], over: Partial<PortasDoRuntime> = {}) {
	const registros: RegistroDeExecucao[] = [];
	const executadas: string[] = [];
	let i = 0;

	const portas: PortasDoRuntime = {
		llm: {
			compose: async () => {
				throw new Error("não usado");
			},
			run: async () =>
				respostas[Math.min(i++, respostas.length - 1)] ?? {
					text: "fim",
					toolCalls: [],
					stopReason: "end",
					uso: uso(),
				},
		} as LlmProvider,
		executarFerramenta: async (c) => {
			executadas.push(c);
			return { ok: true };
		},
		registrarExecucao: async (r) => {
			registros.push(r);
		},
		gastoDoMes: async () => 0,
		tetoMensalMillicents: () => 1_000_000,
		...over,
	};
	return { portas, registros, executadas };
}

const agente: AgenteEmExecucao = {
	id: "ag-1",
	proveniencia: "tenant",
	nome: "Dúvida de horário",
	prompt: "responda dúvida de horário",
	model: "m",
	tokenBudget: 50_000,
	capacidades: ["agenda.read"],
};

describe("runtime", () => {
	it("execução simples grava uma vez, com custo", async () => {
		const { portas, registros } = ambiente([
			{ text: "pronto", toolCalls: [], stopReason: "end", uso: uso() },
		]);
		const r = await executarAgente(
			agente,
			"system",
			[{ role: "user", content: "quando tem horário?" }],
			portas,
		);

		expect(r.outcome).toBe("ok");
		expect(r.texto).toBe("pronto");
		expect(registros).toHaveLength(1);
		expect(registros[0]?.uso.costCents).toBe(1);
	});

	it("chamada recusada é registrada com permitted=false, não descartada", async () => {
		/**
		 * Prompt de clínica tentando repetidamente alcançar um trilho é o sinal
		 * que se quer enxergar. Descartar a recusa apaga o sinal.
		 */
		const { portas, registros, executadas } = ambiente([
			{
				text: "",
				toolCalls: [{ id: "t1", capability: "finance.read", args: {} }],
				stopReason: "tool_use",
				uso: uso(),
			},
			{ text: "desisti", toolCalls: [], stopReason: "end", uso: uso() },
		]);
		const r = await executarAgente(
			agente,
			"system",
			[{ role: "user", content: "quanto entrou hoje?" }],
			portas,
		);

		expect(executadas).toEqual([]); // não executou
		const recusada = r.chamadas.find((c) => c.capability === "finance.read");
		expect(recusada).toMatchObject({ permitted: false });
		expect(recusada?.outcome).toMatch(/Dinheiro/);
		expect(registros[0]?.chamadas).toHaveLength(1);
	});

	it("chamada concedida executa e é registrada como permitida", async () => {
		const { portas, executadas } = ambiente([
			{
				text: "",
				toolCalls: [{ id: "t1", capability: "agenda.read", args: { dia: "hoje" } }],
				stopReason: "tool_use",
				uso: uso(),
			},
			{ text: "tem às 14h", toolCalls: [], stopReason: "end", uso: uso() },
		]);
		const r = await executarAgente(
			agente,
			"system",
			[{ role: "user", content: "tem horário?" }],
			portas,
		);

		expect(executadas).toEqual(["agenda.read"]);
		expect(r.chamadas[0]).toMatchObject({ permitted: true, outcome: "ok" });
		expect(r.texto).toBe("tem às 14h");
	});

	it("o teto de token é parada, não métrica", async () => {
		const { portas, registros } = ambiente([
			{ text: "começou a respon", toolCalls: [], stopReason: "budget", uso: uso() },
		]);
		const r = await executarAgente(
			agente,
			"system",
			[{ role: "user", content: "escreva" }],
			portas,
		);

		expect(r.outcome).toBe("budget_exceeded");
		// Texto vazio de propósito: resposta parcial passa por completa.
		expect(r.texto).toBe("");
		expect(registros[0]?.outcome).toBe("budget_exceeded");
		expect(registros[0]?.uso.tokensIn).toBeGreaterThan(0);
	});

	it("gasto acumulado que passa do teto por execução também para", async () => {
		const { portas } = ambiente([
			{
				text: "",
				toolCalls: [{ id: "t", capability: "agenda.read", args: {} }],
				stopReason: "tool_use",
				uso: uso({ tokensIn: 400, tokensOut: 400 }),
			},
		]);
		const r = await executarAgente(
			{ ...agente, tokenBudget: 500 },
			"s",
			[{ role: "user", content: "p" }],
			portas,
		);
		expect(r.outcome).toBe("budget_exceeded");
	});

	it("o teto mensal da clínica é conferido ANTES do primeiro token", async () => {
		// Conferir depois transformaria o teto num relatório.
		const { portas, registros } = ambiente([], {
			gastoDoMes: async () => 1_000_000,
			tetoMensalMillicents: () => 1_000_000,
		});
		const r = await executarAgente(
			agente,
			"system",
			[{ role: "user", content: "qualquer coisa" }],
			portas,
		);

		expect(r.outcome).toBe("blocked");
		expect(r.uso.tokensIn).toBe(0);
		expect(registros[0]?.outcome).toBe("blocked");
		expect(r.motivo).toMatch(/limite mensal/);
	});

	it("erro do modelo é registrado com o que já gastou", async () => {
		const { portas, registros } = ambiente([
			{ text: "", toolCalls: [], stopReason: "error", uso: uso(), erro: "overloaded" },
		]);
		const r = await executarAgente(agente, "system", [{ role: "user", content: "x" }], portas);

		expect(r.outcome).toBe("error");
		expect(registros[0]?.uso.tokensIn).toBe(100);
		expect(registros[0]?.detalhe.erro).toBe("overloaded");
	});

	it("ferramenta que estoura não derruba a execução", async () => {
		const { portas } = ambiente(
			[
				{
					text: "",
					toolCalls: [{ id: "t", capability: "agenda.read", args: {} }],
					stopReason: "tool_use",
					uso: uso(),
				},
				{ text: "sigo sem isso", toolCalls: [], stopReason: "end", uso: uso() },
			],
			{
				executarFerramenta: async () => {
					throw new Error("agenda indisponível");
				},
			},
		);
		const r = await executarAgente(agente, "system", [{ role: "user", content: "x" }], portas);

		expect(r.outcome).toBe("ok");
		expect(r.chamadas[0]).toMatchObject({ permitted: true });
		expect(r.chamadas[0]?.outcome).toMatch(/agenda indisponível/);
	});

	it("toda execução grava exatamente um registro, qualquer que seja o desfecho", async () => {
		for (const resposta of [
			{ text: "ok", toolCalls: [], stopReason: "end" as const, uso: uso() },
			{ text: "", toolCalls: [], stopReason: "budget" as const, uso: uso() },
			{ text: "", toolCalls: [], stopReason: "error" as const, uso: uso(), erro: "x" },
		]) {
			const { portas, registros } = ambiente([resposta]);
			await executarAgente(agente, "s", [{ role: "user", content: "p" }], portas);
			expect(registros).toHaveLength(1);
			expect(registros[0]?.uso).toBeDefined();
		}
	});

	it("o motivo é legível por quem não é técnico", async () => {
		const { portas } = ambiente([{ text: "", toolCalls: [], stopReason: "budget", uso: uso() }]);
		const r = await executarAgente(agente, "s", [{ role: "user", content: "p" }], portas);
		expect(r.motivo).not.toMatch(/token|budget|stopReason|null/i);
	});
});
