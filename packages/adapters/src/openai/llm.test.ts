import type { AgentRunInput, ComposeInput } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import { nomeDeOpenAI, nomeParaOpenAI, openaiLlm, type TransporteDeChat } from "./llm";

/**
 * O adaptador no formato `/chat/completions`.
 *
 * O que estes testes protegem não é "chamou a API" — é o que muda entre um
 * fornecedor e outro e passa despercebido: quem conta o token cacheado, o que
 * acontece com um nome de ferramenta que tem ponto, e uma resposta cortada no
 * meio que volta parecendo inteira.
 */

const PRECO = { entrada: 0.75, saida: 4.5, leituraDeCache: 0.075, escritaDeCache: 0 };

interface Gravado {
	url: string;
	corpo: Record<string, unknown>;
}

/** O que foi mandado na primeira chamada. Estoura se não houve — é bug do teste. */
function primeira(g: Gravado[]): Gravado {
	const p = g[0];
	if (p === undefined) throw new Error("nenhuma chamada foi feita");
	return p;
}

function transporte(resposta: unknown, status = 200): [TransporteDeChat, Gravado[]] {
	const gravado: Gravado[] = [];
	const t: TransporteDeChat = async (url, init) => {
		gravado.push({ url, corpo: JSON.parse(init.body) });
		return { status, json: async () => resposta };
	};
	return [t, gravado];
}

function motor(resposta: unknown, status = 200) {
	const [t, gravado] = transporte(resposta, status);
	return {
		llm: openaiLlm({
			baseUrl: "https://exemplo.test/v1",
			apiKey: "k",
			modelPadrao: "gpt-5.4-mini",
			preco: PRECO,
			transporte: t,
		}),
		gravado,
	};
}

const composicao = (over: Partial<ComposeInput> = {}): ComposeInput => ({
	clientFirstName: "Ana",
	subject: "limpeza de pele",
	kind: "lapsed",
	facts: { "última visita": "há 45 dias" },
	clientFields: {},
	clinicVoice: "direto",
	maxChars: 300,
	...over,
});

const turno = (over: Partial<AgentRunInput> = {}): AgentRunInput => ({
	system: "sistema",
	messages: [{ role: "user", content: "vai" }],
	tools: [],
	maxTokens: 2000,
	model: "gpt-5.4-mini",
	...over,
});

const resposta = (over: Record<string, unknown> = {}) => ({
	choices: [{ finish_reason: "stop", message: { content: "oi" } }],
	usage: { prompt_tokens: 100, completion_tokens: 20 },
	...over,
});

describe("compõe uma mensagem", () => {
	it("manda o sistema fixo e o pedido, e devolve o texto", async () => {
		const { llm, gravado } = motor(resposta());
		const r = await llm.compose(composicao());

		expect(r.body).toBe("oi");
		expect(primeira(gravado).url).toBe("https://exemplo.test/v1/chat/completions");

		const msgs = primeira(gravado).corpo.messages as Array<{ role: string; content: string }>;
		expect(msgs[0]?.role).toBe("system");
		expect(msgs[0]?.content).toContain("CFM 2.336/2023");
		expect(msgs[1]?.content).toContain("Ana");
		expect(msgs[1]?.content).toContain("última visita: há 45 dias");
	});

	/**
	 * Os modelos de raciocínio recusam `max_tokens`, e a recusa é 400 na
	 * primeira noite — não em desenvolvimento, onde ninguém roda a noite.
	 */
	it("usa max_completion_tokens, nunca max_tokens", async () => {
		const { llm, gravado } = motor(resposta());
		await llm.compose(composicao());

		expect(primeira(gravado).corpo).toHaveProperty("max_completion_tokens");
		expect(primeira(gravado).corpo).not.toHaveProperty("max_tokens");
	});
});

describe("a conta do token", () => {
	/**
	 * `prompt_tokens` **inclui** os cacheados, ao contrário da Anthropic. Sem
	 * subtrair, o token cacheado é cobrado duas vezes, e o erro cresce
	 * justamente quando o cache está funcionando — que é quando ninguém olha.
	 */
	it("não cobra o token cacheado duas vezes", async () => {
		const { llm } = motor(
			resposta({
				usage: {
					prompt_tokens: 1000,
					completion_tokens: 0,
					prompt_tokens_details: { cached_tokens: 800 },
				},
			}),
		);

		const r = await llm.compose(composicao());

		expect(r.uso.tokensIn).toBe(200);
		expect(r.uso.tokensCacheRead).toBe(800);

		// 200 × $0,75 + 800 × $0,075 por milhão = $0,00021 = 0,021 centavo.
		expect(r.uso.costCents).toBeCloseTo(0.021, 4);
	});

	/** Este formato não cobra escrita de cache. Zero é o número, não a ausência dele. */
	it("escrita de cache é sempre zero", async () => {
		const { llm } = motor(resposta());
		const r = await llm.compose(composicao());
		expect(r.uso.tokensCacheWrite).toBe(0);
	});
});

describe("o nome da ferramenta atravessa o ponto", () => {
	/** `^[a-zA-Z0-9_-]+$`: ponto em nome de função volta 400. */
	it("troca ponto por sublinhado duplo, e volta", () => {
		expect(nomeParaOpenAI("agenda.read")).toBe("agenda__read");
		expect(nomeDeOpenAI("agenda__read")).toBe("agenda.read");
		expect(nomeDeOpenAI(nomeParaOpenAI("agenda.suggestSlot"))).toBe("agenda.suggestSlot");
	});

	it("nenhum nome mandado ao modelo tem ponto", async () => {
		const { llm, gravado } = motor(resposta());
		await llm.run(
			turno({
				tools: [{ name: "agenda.read", description: "ler", inputSchema: { type: "object" } }],
			}),
		);

		const tools = primeira(gravado).corpo.tools as Array<{ function: { name: string } }>;
		expect(tools[0]?.function.name).toBe("agenda__read");
	});

	it("a chamada que volta é traduzida de volta para a capacidade", async () => {
		const { llm } = motor(
			resposta({
				choices: [
					{
						finish_reason: "tool_calls",
						message: {
							content: null,
							tool_calls: [
								{
									id: "c1",
									function: { name: "agenda__read", arguments: '{"dia":"2026-08-24"}' },
								},
							],
						},
					},
				],
			}),
		);

		const r = await llm.run(turno());

		expect(r.stopReason).toBe("tool_use");
		expect(r.toolCalls[0]?.capability).toBe("agenda.read");
		expect(r.toolCalls[0]?.args).toEqual({ dia: "2026-08-24" });
	});

	/**
	 * Argumento que não parseia vira `{}` em vez de derrubar o turno: o runtime
	 * confere a chamada e registra o desfecho, e uma recusa com motivo vale mais
	 * que um turno morto sem registro.
	 */
	it("argumento quebrado vira objeto vazio, não exceção", async () => {
		const { llm } = motor(
			resposta({
				choices: [
					{
						finish_reason: "tool_calls",
						message: { tool_calls: [{ id: "c1", function: { name: "x", arguments: "{ nao" } }] },
					},
				],
			}),
		);

		const r = await llm.run(turno());
		expect(r.toolCalls[0]?.args).toEqual({});
	});

	/** Array vazio de ferramentas é recusado por parte dos fornecedores do formato. */
	it("sem ferramenta concedida, a chave nem vai", async () => {
		const { llm, gravado } = motor(resposta());
		await llm.run(turno({ tools: [] }));
		expect(primeira(gravado).corpo).not.toHaveProperty("tools");
	});
});

describe("quando para no meio", () => {
	/** Resposta truncada é a pior das saídas: ela passa por completa. */
	it("length vira budget, não fim", async () => {
		const { llm } = motor(
			resposta({ choices: [{ finish_reason: "length", message: { content: "metade da fra" } }] }),
		);

		const r = await llm.run(turno());
		expect(r.stopReason).toBe("budget");
	});

	it("erro do fornecedor vira stopReason error com a mensagem dele", async () => {
		const { llm } = motor({ error: { message: "sem crédito" } }, 429);

		const r = await llm.run(turno());

		expect(r.stopReason).toBe("error");
		expect(r.erro).toContain("sem crédito");
		expect(r.text).toBe("");
	});

	/**
	 * `compose` **não** engole o erro: quem compõe é a varredura, e uma
	 * mensagem vazia entrando no guarda-corpo seria uma mensagem vazia saindo
	 * para a cliente.
	 */
	it("compose deixa o erro subir", async () => {
		const { llm } = motor({ error: { message: "sem crédito" } }, 429);
		await expect(llm.compose(composicao())).rejects.toThrow("sem crédito");
	});
});
