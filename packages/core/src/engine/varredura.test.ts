import { describe, expect, it } from "vitest";
import type { ClienteParaVarredura } from "./detectores";
import { CONFIGURACAO_INICIAL } from "./roteamento";
import {
	contagemFecha,
	type DadosDaCliente,
	type EntradaCompleta,
	fraseDaVarredura,
	type OpcoesDaVarredura,
	rodarVarredura,
} from "./varredura";

const HOJE = "2026-09-01";
/** 14h em São Paulo: dentro do horário de contato. */
const AGORA = new Date("2026-09-01T17:00:00Z");

function recuar(dias: number): string {
	const d = new Date(`${HOJE}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - dias);
	return d.toISOString().slice(0, 10);
}

const cliente = (
	over: Partial<ClienteParaVarredura> & { clientId: string },
): ClienteParaVarredura => ({
	ultimaVisita: recuar(10),
	primeiraVisita: recuar(400),
	visitas: 12,
	valor12mCents: 500_000,
	aniversario: null,
	creditoCents: 0,
	sessoesParadas: 0,
	planoVenceEm: null,
	temAgendamentoFuturo: false,
	...over,
});

const entrada = (over: Partial<EntradaCompleta> = {}): EntradaCompleta => ({
	clientes: [],
	recentes: [],
	vagas: [],
	retornosDevidos: [],
	perfis: [],
	estatisticas: new Map(),
	config: CONFIGURACAO_INICIAL,
	fusoDaClinica: "America/Sao_Paulo",
	...over,
});

const dadosOk: DadosDaCliente = {
	optedOut: false,
	consentiuContato: true,
	horasDesdeAUltima: null,
};

const opts = (over: Partial<OpcoesDaVarredura> = {}): OpcoesDaVarredura => ({
	hoje: HOJE,
	agora: AGORA,
	compor: async () => "Oi Ana, faz um tempo. Quer que eu reserve um horário?",
	dadosDaCliente: () => dadosOk,
	...over,
});

describe("a varredura inteira", () => {
	it("detecta, pontua, compõe, avalia e roteia", async () => {
		const r = await rodarVarredura(
			entrada({
				clientes: [cliente({ clientId: "c1", ultimaVisita: recuar(120) })],
			}),
			opts(),
		);

		expect(r.contagem.detectadas).toBe(1);
		expect(r.contagem.compostas).toBe(1);
		expect(r.roteamento.radar).toHaveLength(1);
	});

	it("a conta fecha: nada some no meio do caminho", async () => {
		/**
		 * Uma oportunidade que desaparece é o pior defeito deste módulo — ninguém
		 * reclama de um card que nunca existiu.
		 */
		const muitos = Array.from({ length: 12 }, (_, i) =>
			cliente({ clientId: `c${i}`, ultimaVisita: recuar(100 + i) }),
		);
		const r = await rodarVarredura(entrada({ clientes: muitos }), opts());

		expect(contagemFecha(r.contagem)).toBe(true);
		expect(r.contagem.detectadas).toBe(12);
		expect(r.contagem.noRadar).toBe(5);
		expect(r.contagem.retidas).toBe(7);
	});

	it("nada com veredicto de bloqueio chega ao Radar nem ao automático", async () => {
		/** O critério da tarefa. */
		const r = await rodarVarredura(
			entrada({ clientes: [cliente({ clientId: "c1", ultimaVisita: recuar(120) })] }),
			opts({ compor: async () => "Resultado garantido!" }),
		);

		expect(r.roteamento.radar).toEqual([]);
		expect(r.roteamento.autopilot).toEqual([]);
		expect(r.contagem.bloqueadas).toBe(1);
	});

	it("cliente que pediu para sair não gera mensagem", async () => {
		const r = await rodarVarredura(
			entrada({ clientes: [cliente({ clientId: "c1", ultimaVisita: recuar(120) })] }),
			opts({ dadosDaCliente: () => ({ ...dadosOk, optedOut: true }) }),
		);
		expect(r.contagem.bloqueadas).toBe(1);
		expect(r.roteamento.radar).toEqual([]);
	});

	it("fora do horário, tudo é adiado em vez de enviado", async () => {
		const r = await rodarVarredura(
			entrada({ clientes: [cliente({ clientId: "c1", ultimaVisita: recuar(120) })] }),
			opts({ agora: new Date("2026-09-02T02:00:00Z") }),
		);
		expect(r.contagem.adiadas).toBe(1);
		expect(r.contagem.noRadar).toBe(0);
	});

	it("clínica vazia não quebra nem inventa card", async () => {
		const r = await rodarVarredura(entrada(), opts());
		expect(r.contagem.detectadas).toBe(0);
		expect(contagemFecha(r.contagem)).toBe(true);
		expect(fraseDaVarredura(r.contagem)).toBe("Nenhuma oportunidade esta noite.");
	});
});

describe("o revisor é opcional", () => {
	it("sem veredicto, a varredura roda igual", async () => {
		/** Um motor que não roda sem o modelo para quando a OpenAI pisca. */
		const c = [cliente({ clientId: "c1", ultimaVisita: recuar(120) })];
		const semRevisao = await rodarVarredura(entrada({ clientes: c }), opts());
		expect(semRevisao.contagem.noRadar).toBe(1);
		expect(semRevisao.suprimidas).toEqual([]);
	});

	it("com supressão, o card não aparece e o motivo fica registrado", async () => {
		const c = Array.from({ length: 2 }, (_, i) =>
			cliente({ clientId: `c${i}`, ultimaVisita: recuar(100 + i) }),
		);
		const primeira = await rodarVarredura(entrada({ clientes: c }), opts());
		const alvo = primeira.roteamento.radar[0]?.item.id as string;

		const r = await rodarVarredura(
			entrada({ clientes: c }),
			opts({
				revisar: async () => ({
					suppress: [{ id: alvo, reason: "Cliente avisou que está viajando." }],
					merge: [],
					order: [],
					enrich: [],
				}),
			}),
		);

		expect(r.contagem.suprimidasPeloRevisor).toBe(1);
		expect(r.suprimidas[0]?.motivo).toMatch(/viajando/);
		expect(r.roteamento.radar.map((x) => x.item.id)).not.toContain(alvo);
		expect(contagemFecha(r.contagem)).toBe(true);
	});
});

describe("o revisor é um passo, não uma dependência", () => {
	/**
	 * Um motor que não roda sem o modelo é um motor que para quando o
	 * fornecedor pisca. A noite tem que terminar igual à noite sem revisor.
	 */
	it("revisor que estoura não derruba a varredura", async () => {
		const c = [cliente({ clientId: "c1", ultimaVisita: recuar(120) })];

		const semRevisor = await rodarVarredura(entrada({ clientes: c }), opts());
		const comRevisorCaido = await rodarVarredura(
			entrada({ clientes: c }),
			opts({
				revisar: async () => {
					throw new Error("o fornecedor caiu");
				},
			}),
		);

		expect(comRevisorCaido.contagem).toEqual(semRevisor.contagem);
		expect(contagemFecha(comRevisorCaido.contagem)).toBe(true);
	});
});

describe("o sinal comportamental entra na fila", () => {
	it("cliente em risco vira oportunidade com o valor em risco", async () => {
		/**
		 * O modelo de risco já sabe quanto ela vale e por que está saindo.
		 * Repetir a conta num detector seria ter duas versões dela.
		 */
		const r = await rodarVarredura(
			entrada({
				clientes: [cliente({ clientId: "c1", ultimaVisita: recuar(10) })],
				perfis: [
					{
						clientId: "c1",
						rec90: 1,
						ant90: 10,
						semVir: 10,
						semComprar: 100,
						valor12mCents: 900_000,
						taxaFuro: 0,
						cicloCompraDias: 30,
						queda: -0.9,
						valorEmRiscoCents: 810_000,
					},
				],
			}),
			opts(),
		);

		expect(r.contagem.detectadas).toBe(1);
		expect(r.roteamento.radar[0]?.item.valorCents).toBe(810_000);
	});
});

describe("a frase do resumo", () => {
	it("diz para onde tudo foi", async () => {
		const muitos = Array.from({ length: 8 }, (_, i) =>
			cliente({ clientId: `c${i}`, ultimaVisita: recuar(100 + i) }),
		);
		const r = await rodarVarredura(entrada({ clientes: muitos }), opts());
		const f = fraseDaVarredura(r.contagem);
		expect(f).toMatch(/8 oportunidades/);
		expect(f).toMatch(/5 no Radar/);
		expect(f).toMatch(/3 retidas/);
	});
});
