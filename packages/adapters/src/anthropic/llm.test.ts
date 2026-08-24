import type Anthropic from "@anthropic-ai/sdk";
import { assertDimensoes, DIMENSOES_DO_EMBEDDING, DimensaoInesperadaError } from "@pelevia/ports";
import { describe, expect, it, vi } from "vitest";
import { anthropicLlm, type PrecoPorMilhao } from "./llm";

/** Preço redondo, para a conta do teste ser conferível de cabeça. */
const PRECO: PrecoPorMilhao = {
	entrada: 10,
	saida: 100,
	leituraDeCache: 1,
	escritaDeCache: 12.5,
};

type Resposta = Partial<Anthropic.Message>;

function clienteFalso(resposta: Resposta | (() => never)) {
	// O parâmetro é declarado para que `create.mock.calls[0][0]` tenha tipo —
	// sem ele o TypeScript infere a tupla vazia.
	const create = vi.fn(async (_params: Anthropic.MessageCreateParams) => {
		if (typeof resposta === "function") resposta();
		return {
			id: "msg_1",
			type: "message",
			role: "assistant",
			model: "claude-opus-4-7",
			content: [],
			stop_reason: "end_turn",
			stop_sequence: null,
			usage: { input_tokens: 0, output_tokens: 0 },
			...resposta,
		} as Anthropic.Message;
	});
	return { client: { messages: { create } } as never, create };
}

const llm = (r: Resposta | (() => never)) => {
	const { client, create } = clienteFalso(r);
	return {
		provider: anthropicLlm({ client, modelPadrao: "claude-opus-4-7", preco: PRECO }),
		create,
	};
};

const entradaDeTurno = {
	system: "preâmbulo\n\n## Restrições\n- não prometa resultado",
	messages: [{ role: "user" as const, content: "quanto custa botox?" }],
	tools: [{ name: "agenda.read", description: "lê a agenda", inputSchema: { type: "object" } }],
	maxTokens: 512,
	model: "",
};

describe("contabilidade de token e custo", () => {
	it("conta entrada, saída e cache", async () => {
		const { provider } = llm({
			content: [{ type: "text", text: "oi", citations: null }],
			usage: {
				input_tokens: 1_000_000,
				output_tokens: 1_000_000,
				cache_read_input_tokens: 1_000_000,
				cache_creation_input_tokens: 1_000_000,
			} as Anthropic.Usage,
		});
		const r = await provider.run(entradaDeTurno);

		// 10 + 100 + 1 + 12,5 dólares = 123,5 → 12350 centavos
		expect(r.uso.costCents).toBe(12350);
		expect(r.uso.tokensCacheRead).toBe(1_000_000);
	});

	it("uso vem preenchido mesmo quando a chamada estoura", async () => {
		/**
		 * Chamada que falha **também gastou token**. Não contá-la subestima o
		 * custo por clínica exatamente no dia em que algo deu errado e houve
		 * retentativa — que é o dia em que a conta cresce.
		 */
		const { provider } = llm(() => {
			throw Object.assign(new Error("overloaded"), {
				error: { usage: { input_tokens: 500_000, output_tokens: 0 } },
			});
		});
		const r = await provider.run(entradaDeTurno);

		expect(r.stopReason).toBe("error");
		expect(r.erro).toMatch(/overloaded/);
		expect(r.uso.tokensIn).toBe(500_000);
		expect(r.uso.costCents).toBe(500);
	});

	it("erro sem uso não vira NaN", async () => {
		const { provider } = llm(() => {
			throw new Error("timeout");
		});
		const r = await provider.run(entradaDeTurno);
		expect(r.uso.costCents).toBe(0);
		expect(Number.isNaN(r.uso.costCents)).toBe(false);
	});

	it("registra qual modelo gerou o custo", async () => {
		const { provider } = llm({ content: [] });
		const r = await provider.run({ ...entradaDeTurno, model: "claude-haiku-4-5" });
		expect(r.uso.model).toBe("claude-haiku-4-5");
	});
});

describe("motivo de parada", () => {
	it("`max_tokens` vira `budget`, não uma resposta truncada", async () => {
		// Resposta truncada é a pior saída possível: passa por completa.
		const { provider } = llm({
			content: [{ type: "text", text: "começou a respon", citations: null }],
			stop_reason: "max_tokens",
		});
		const r = await provider.run(entradaDeTurno);
		expect(r.stopReason).toBe("budget");
	});

	it("chamada de ferramenta vira `tool_use`", async () => {
		const { provider } = llm({
			content: [
				{ type: "tool_use", id: "t1", name: "agenda.read", input: { dia: "2026-08-22" } },
			] as Anthropic.ContentBlock[],
			stop_reason: "tool_use",
		});
		const r = await provider.run(entradaDeTurno);
		expect(r.stopReason).toBe("tool_use");
		expect(r.toolCalls).toEqual([
			{ id: "t1", capability: "agenda.read", args: { dia: "2026-08-22" } },
		]);
	});

	it("resposta normal vira `end`", async () => {
		const { provider } = llm({ content: [{ type: "text", text: "pronto", citations: null }] });
		expect((await provider.run(entradaDeTurno)).stopReason).toBe("end");
	});
});

describe("a porta não decide o que o agente pode", () => {
	it("repassa exatamente as ferramentas recebidas, sem filtrar", async () => {
		// A permissão é conferida pelo runtime. Se fosse conferida aqui, mudaria
		// junto com o fornecedor de modelo.
		const { provider, create } = llm({ content: [] });
		await provider.run({
			...entradaDeTurno,
			tools: [
				{ name: "agenda.read", description: "a", inputSchema: { type: "object" } },
				{ name: "finance.read", description: "b", inputSchema: { type: "object" } },
			],
		});
		const enviado = create.mock.calls[0]?.[0] as unknown as { tools: { name: string }[] };
		expect(enviado.tools.map((t) => t.name)).toEqual(["agenda.read", "finance.read"]);
	});

	it("manda o system exatamente como veio, com os trilhos no fim", async () => {
		const { provider, create } = llm({ content: [] });
		await provider.run(entradaDeTurno);
		const enviado = create.mock.calls[0]?.[0] as unknown as { system: string };
		expect(enviado.system).toBe(entradaDeTurno.system);
	});
});

describe("composição de mensagem", () => {
	it("o prompt de sistema é fixo, e o que varia vai na mensagem", async () => {
		/**
		 * Cache de prefixo é casamento de prefixo: qualquer byte diferente
		 * invalida tudo depois. Nome da cliente no system zeraria o cache a
		 * cada mensagem.
		 */
		const { provider, create } = llm({
			content: [{ type: "text", text: "Oi Maria", citations: null }],
		});

		await provider.compose({
			clientFirstName: "Maria",
			subject: "Botox",
			kind: "return_due",
			facts: { data: "12/05", profissional: "Ludmilla" },
			clientFields: {},
			clinicVoice: "direto",
			maxChars: 300,
		});
		await provider.compose({
			clientFirstName: "Joana",
			subject: null,
			kind: "lapsed",
			facts: {},
			clientFields: {},
			clinicVoice: "direto",
			maxChars: 300,
		});

		const a = create.mock.calls[0]?.[0] as unknown as { system: string; cache_control?: unknown };
		const b = create.mock.calls[1]?.[0] as unknown as { system: string };
		expect(a.system).toBe(b.system);
		expect(a.cache_control).toEqual({ type: "ephemeral" });
	});

	it("assunto nulo não vira aviso de que existe assunto proibido", async () => {
		// O modelo nunca é informado de que há algo a evitar — ele simplesmente
		// não recebe a informação.
		const { provider, create } = llm({ content: [{ type: "text", text: "Oi", citations: null }] });
		await provider.compose({
			clientFirstName: "Maria",
			subject: null,
			kind: "lapsed",
			facts: {},
			clientFields: {},
			clinicVoice: "direto",
			maxChars: 200,
		});
		const enviado = JSON.stringify(create.mock.calls[0]?.[0]);
		expect(enviado).not.toMatch(/sensív|sensiv|não mencione|evite citar/i);
	});

	it("o system proíbe promessa de resultado e cita a resolução", async () => {
		const { provider, create } = llm({ content: [] });
		await provider.compose({
			clientFirstName: "M",
			subject: null,
			kind: "x",
			facts: {},
			clientFields: {},
			clinicVoice: "",
			maxChars: 100,
		});
		const enviado = create.mock.calls[0]?.[0] as unknown as { system: string };
		expect(enviado.system).toMatch(/CFM 2\.336\/2023/);
	});
});

describe("porta de embedding", () => {
	it("aceita a dimensão certa", () => {
		expect(() => assertDimensoes([new Array(DIMENSOES_DO_EMBEDDING).fill(0)])).not.toThrow();
	});

	it("recusa dimensão diferente antes de o vetor chegar ao banco", () => {
		// Lá o erro seria opaco; aqui ele diz o que a troca de modelo custa.
		expect(() => assertDimensoes([[1, 2, 3]])).toThrow(DimensaoInesperadaError);
		expect(() => assertDimensoes([[1, 2, 3]])).toThrow(/migração de schema/);
	});

	it("é porta separada do LlmProvider, e o teste é a assinatura", () => {
		// Reembedar quando o modelo muda é migração; precisa de interface
		// própria a que se possa fixar versão.
		expect(DIMENSOES_DO_EMBEDDING).toBe(1536);
	});
});

/**
 * As anotações da clínica.
 *
 * Chegam num bloco próprio e rotuladas como anotação, e não misturadas aos
 * fatos: o modelo trata "última visita: há 45 dias" e "quem indicou: Marina" de
 * formas diferentes, e deve mesmo — o primeiro é conta do sistema, o segundo é
 * alguém tendo digitado aquilo.
 */
describe("as anotações da clínica no prompt", () => {
	it("vão num bloco próprio, separadas dos fatos", async () => {
		const { provider, create } = llm({ content: [] });
		await provider.compose({
			clientFirstName: "Maria",
			subject: null,
			kind: "lapsed",
			facts: { diasDesdeUltimaVisita: "120" },
			clientFields: { "Quem indicou": "Marina" },
			clinicVoice: "",
			maxChars: 200,
		});
		const enviado = JSON.stringify(create.mock.calls[0]?.[0]);
		expect(enviado).toMatch(/anotou sobre ela/);
		expect(enviado).toMatch(/Quem indicou: Marina/);
	});

	/**
	 * Sem anotação, o bloco some inteiro. Um cabeçalho seguido de nada gasta
	 * token e ainda sugere ao modelo que havia algo ali.
	 */
	it("sem anotação, o bloco não aparece", async () => {
		const { provider, create } = llm({ content: [] });
		await provider.compose({
			clientFirstName: "Maria",
			subject: null,
			kind: "lapsed",
			facts: {},
			clientFields: {},
			clinicVoice: "",
			maxChars: 200,
		});
		expect(JSON.stringify(create.mock.calls[0]?.[0])).not.toMatch(/anotou sobre ela/);
	});

	it("o prompt de sistema não muda por causa delas — o cache continua valendo", async () => {
		const { provider, create } = llm({ content: [] });
		const base = {
			clientFirstName: "Maria",
			subject: null,
			kind: "lapsed",
			facts: {},
			clinicVoice: "",
			maxChars: 200,
		};
		await provider.compose({ ...base, clientFields: {} });
		await provider.compose({ ...base, clientFields: { "Tipo de pele": "III" } });
		const a = create.mock.calls[0]?.[0] as unknown as { system: string };
		const b = create.mock.calls[1]?.[0] as unknown as { system: string };
		expect(a.system).toBe(b.system);
	});
});
