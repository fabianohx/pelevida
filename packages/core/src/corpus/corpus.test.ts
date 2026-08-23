import { afterEach, describe, expect, it, vi } from "vitest";
import { dividirEmTrechos } from "./chunk";
import { classificar, deveQuarentenar, LIMITE_QUARENTENA } from "./classify";
import {
	type EstadoIngestao,
	type FonteParaIngerir,
	ingerir,
	type PortasDeIngestao,
	type TrechoIndexavel,
} from "./ingest";

const semClientes = { nomesDeClientes: [] as string[] };

describe("classificação na porta", () => {
	it("texto comum é público", () => {
		const c = classificar("Tabela de preços 2026. Limpeza de pele: R$ 180.", semClientes);
		expect(c.privacy).toBe("public");
		expect(c.evidencia).toEqual([]);
	});

	it("termo sensível marca como sensível e diz qual foi", () => {
		const c = classificar("Protocolo de EMAGRECIMENTO com tirzepatida.", semClientes);
		expect(c.privacy).toBe("sensitive");
		expect(c.evidencia).toContain("TIRZEPATIDA");
	});

	it("documento que nomeia uma cliente real é sensível SEM nenhuma palavra sensível", () => {
		/**
		 * O caso que a lista de termos não pega, e o mais provável de acontecer:
		 * um protocolo com exemplos reais. Nada aqui é palavra-chave sensível.
		 */
		const texto = "Exemplo de evolução: Maria Souza Ferreira respondeu bem à segunda sessão.";
		const c = classificar(texto, { nomesDeClientes: ["Maria Souza Ferreira", "Ana Lima Costa"] });
		expect(c.privacy).toBe("sensitive");
		expect(c.evidencia).toEqual(["Maria Souza Ferreira"]);
		expect(c.motivo).toMatch(/cita pelo nome/);
	});

	it("acha o nome mesmo com acento e caixa diferentes", () => {
		const c = classificar("atendimento de JOAO DA SILVA PEREIRA às 14h", {
			nomesDeClientes: ["João da Silva Pereira"],
		});
		expect(c.privacy).toBe("sensitive");
	});

	it("primeiro nome sozinho não conta", () => {
		// "Ana" casaria com metade dos documentos, e classificador que marca
		// tudo é classificador que alguém desliga.
		const c = classificar("Ana atende às terças.", { nomesDeClientes: ["Ana"] });
		expect(c.privacy).toBe("public");
	});

	it("sobrenome curto demais também não conta", () => {
		const c = classificar("Reunião com Ana Li.", { nomesDeClientes: ["Ana Li"] });
		expect(c.privacy).toBe("public");
	});

	it.each([
		["CPF 529.982.247-25 no cadastro", "CPF"],
		["ligar para (31) 99999-8888", "telefone"],
		["nascida em 14/03/1988", "nascimento"],
	])("%s é sensível (%s)", (texto) => {
		expect(classificar(texto, semClientes).privacy).toBe("sensitive");
	});

	it("documento denso em nomes vai para quarentena, não vira trecho", () => {
		const nomes = Array.from({ length: LIMITE_QUARENTENA }, (_, i) => `Cliente Numero${i} Silva`);
		const c = classificar(nomes.join(", "), { nomesDeClientes: nomes });
		expect(deveQuarentenar(c)).toBe(true);
	});

	it("um nome só não vai para quarentena", () => {
		const c = classificar("Maria Souza Ferreira", { nomesDeClientes: ["Maria Souza Ferreira"] });
		expect(deveQuarentenar(c)).toBe(false);
	});

	it("o motivo é legível por quem trabalha na clínica", () => {
		for (const t of ["tirzepatida", "CPF 529.982.247-25", "preço da limpeza"]) {
			const m = classificar(t, semClientes).motivo;
			expect(m).not.toMatch(/regex|null|privacy_class|schema|SENSITIVE_TERMS/i);
			expect(m.length).toBeGreaterThan(10);
		}
	});
});

describe("o classificador não fala com a rede", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("funciona com `fetch` estourando", () => {
		/**
		 * Perguntar a um modelo se o texto é sensível significa **mandar o texto
		 * para o modelo** — exatamente o que a regra existe para impedir. O
		 * stub que estoura é a prova de que não há chamada escondida.
		 */
		vi.stubGlobal("fetch", () => {
			throw new Error("o classificador não pode fazer chamada de rede");
		});
		expect(classificar("Protocolo de emagrecimento", semClientes).privacy).toBe("sensitive");
		expect(classificar("Tabela de preços", semClientes).privacy).toBe("public");
	});
});

describe("corte em trechos", () => {
	it("texto curto vira um trecho só", () => {
		expect(dividirEmTrechos("Uma linha.")).toEqual([{ ordinal: 0, body: "Uma linha." }]);
	});

	it("texto vazio não vira trecho nenhum", () => {
		expect(dividirEmTrechos("   \n\n  ")).toEqual([]);
	});

	it("corta em fronteira de parágrafo", () => {
		const p = (n: number) => `Parágrafo ${n}. ${"x".repeat(90)}`;
		const t = dividirEmTrechos([p(1), p(2), p(3)].join("\n\n"), { maxChars: 120, overlapChars: 0 });
		expect(t).toHaveLength(3);
		expect(t[0]?.body).toContain("Parágrafo 1");
		expect(t[1]?.body).toContain("Parágrafo 2");
	});

	it("parágrafo maior que o teto é partido em frases", () => {
		const texto = `${"Frase curta. ".repeat(40)}`;
		const t = dividirEmTrechos(texto, { maxChars: 100, overlapChars: 0 });
		expect(t.length).toBeGreaterThan(1);
		for (const x of t) expect(x.body.length).toBeLessThanOrEqual(100);
	});

	it("frase maior que o teto é partida por caractere, sem perder nada", () => {
		const texto = "a".repeat(250);
		const t = dividirEmTrechos(texto, { maxChars: 100, overlapChars: 0 });
		expect(t.map((x) => x.body).join("")).toBe(texto);
	});

	it("ordinais são sequenciais a partir de zero", () => {
		const t = dividirEmTrechos(
			Array.from({ length: 5 }, (_, i) => `P${i} ${"y".repeat(80)}`).join("\n\n"),
			{
				maxChars: 100,
				overlapChars: 0,
			},
		);
		expect(t.map((x) => x.ordinal)).toEqual(t.map((_, i) => i));
	});
});

/** Porta falsa que registra a ordem exata das transições. */
function portasFalsas(over: Partial<PortasDeIngestao> = {}) {
	const estados: EstadoIngestao[] = [];
	let gravados: TrechoIndexavel[] = [];
	const portas: PortasDeIngestao = {
		buscar: async () => ({ texto: "Tabela de preços 2026.", bytes: 22 }),
		nomesDeClientes: async () => [],
		substituirTrechos: async (_id, t) => {
			gravados = t;
		},
		marcarEstado: async (_id, estado) => {
			estados.push(estado);
		},
		...over,
	};
	return { portas, estados, trechos: () => gravados };
}

const fonte: FonteParaIngerir = {
	id: "f1",
	kind: "document",
	title: "Tabela",
	locator: "s3://tabela.pdf",
	body: null,
};

describe("a máquina de estados da ingestão", () => {
	it("passa por classified antes de indexed, sempre", async () => {
		const { portas, estados } = portasFalsas();
		const r = await ingerir(fonte, portas);
		expect(r.estado).toBe("indexed");
		expect(estados).toEqual(["fetching", "classified", "indexed"]);
	});

	it("nunca vai de fetching direto para indexed", async () => {
		const { portas, estados } = portasFalsas();
		await ingerir(fonte, portas);
		const i = estados.indexOf("indexed");
		expect(estados[i - 1]).toBe("classified");
	});

	it("falha na leitura vira `failed` com motivo, e não indexa", async () => {
		const { portas, estados } = portasFalsas({
			buscar: async () => {
				throw new Error("404 no object storage");
			},
		});
		const r = await ingerir(fonte, portas);
		expect(r.estado).toBe("failed");
		expect(r.motivo).toMatch(/Não foi possível ler a fonte/);
		expect(estados).not.toContain("indexed");
	});

	it("fonte vazia vai para quarentena com explicação", async () => {
		const { portas } = portasFalsas({ buscar: async () => ({ texto: "   ", bytes: 3 }) });
		const r = await ingerir(fonte, portas);
		expect(r.estado).toBe("quarantined");
		expect(r.motivo).toMatch(/vazia|não tem texto/);
	});

	it("documento denso em nomes é quarentenado inteiro", async () => {
		const nomes = Array.from({ length: LIMITE_QUARENTENA }, (_, i) => `Cliente Numero${i} Silva`);
		const { portas, trechos } = portasFalsas({
			buscar: async () => ({ texto: nomes.join(", "), bytes: 100 }),
			nomesDeClientes: async () => nomes,
		});
		const r = await ingerir(fonte, portas);
		expect(r.estado).toBe("quarantined");
		expect(trechos()).toEqual([]);
	});

	it("todo trecho carrega a privacidade da fonte", async () => {
		const { portas, trechos } = portasFalsas({
			buscar: async () => ({ texto: "Protocolo de emagrecimento com enzimas.", bytes: 40 }),
		});
		await ingerir(fonte, portas);
		expect(trechos().length).toBeGreaterThan(0);
		for (const t of trechos()) expect(t.privacy).toBe("sensitive");
	});

	it("prompt não busca nada, usa o corpo que já tem", async () => {
		let buscou = false;
		const { portas } = portasFalsas({
			buscar: async () => {
				buscou = true;
				return { texto: "", bytes: 0 };
			},
		});
		const r = await ingerir(
			{
				id: "p1",
				kind: "prompt",
				title: "Mestre",
				locator: null,
				body: "Fale como a clínica fala.",
			},
			portas,
		);
		expect(buscou).toBe(false);
		expect(r.estado).toBe("indexed");
	});

	it("substituir é uma chamada só, para a troca ser atômica", async () => {
		// Acrescentar deixaria trecho velho recuperável quando o documento
		// encolhe; duas chamadas deixariam metade de cada versão se falhar.
		let chamadas = 0;
		const { portas } = portasFalsas({
			substituirTrechos: async () => {
				chamadas += 1;
			},
		});
		await ingerir(fonte, portas);
		expect(chamadas).toBe(1);
	});
});
