import { describe, expect, it } from "vitest";
import {
	aplicarRevisao,
	type ItemDaFila,
	LIMITE_ACEITAVEL_DE_ERRO,
	medirRevisor,
	type ReviewVerdict,
	type SupressaoComDesfecho,
	semRevisor,
	VEREDICTO_VAZIO,
} from "./revisor";

const item = (id: string, valorEsperadoCents: number): ItemDaFila => ({
	id,
	especie: "lapsed",
	clientId: `cli-${id}`,
	valorCents: valorEsperadoCents * 2,
	explicacao: `Motivo de ${id}.`,
	probabilidade: 0.5,
	valorEsperadoCents,
	baseadoEmDadoLocal: false,
});

const fila = [item("a", 500_00), item("b", 400_00), item("c", 300_00)];

const veredicto = (over: Partial<ReviewVerdict> = {}): ReviewVerdict => ({
	...VEREDICTO_VAZIO,
	...over,
});

describe("o tipo é a garantia", () => {
	it("o veredicto não tem campo para criar oportunidade nem mexer em valor", () => {
		/**
		 * A regra 12, verificada na forma. Um prompt de clínica pedindo "adicione
		 * a Ana" não tem onde escrever isso — não é instrução recusada, é
		 * instrução sem destino.
		 */
		const campos = Object.keys(VEREDICTO_VAZIO).sort();
		expect(campos).toEqual(["enrich", "merge", "order", "suppress"]);

		const proibidos = ["add", "create", "valorCents", "valor", "probabilidade", "score"];
		for (const p of proibidos) {
			expect(campos).not.toContain(p);
		}
	});

	it("enriquecer só acrescenta texto, nunca número", () => {
		const r = aplicarRevisao(fila, veredicto({ enrich: [{ id: "a", note: "Está de licença." }] }));
		const a = r.fila.find((i) => i.id === "a");
		expect(a?.nota).toBe("Está de licença.");
		expect(a?.valorEsperadoCents).toBe(500_00);
		expect(a?.probabilidade).toBe(0.5);
	});

	/**
	 * A nota fica em **campo próprio**, e não colada na explicação.
	 *
	 * Colar produzia uma frase costurada de duas fontes que a tela mostrava
	 * como um bloco só — e, quando o revisor parafraseava a régua, o card
	 * repetia a mesma informação duas vezes com maiúsculas diferentes. Foi o
	 * que apareceu na primeira noite de verdade.
	 */
	it("a nota não é colada na explicação", () => {
		const r = aplicarRevisao(fila, veredicto({ enrich: [{ id: "a", note: "Está de licença." }] }));
		const a = r.fila.find((i) => i.id === "a");
		const original = fila.find((i) => i.id === "a");

		expect(a?.explicacao).toBe(original?.explicacao);
		expect(a?.explicacao).not.toMatch(/licença/);
	});

	/** Sem anotação, o campo nem existe — em vez de existir vazio. */
	it("quem não foi anotado não ganha campo", () => {
		const r = aplicarRevisao(fila, veredicto({ enrich: [{ id: "a", note: "x" }] }));
		expect(r.fila.find((i) => i.id === "b")?.nota).toBeUndefined();
	});
});

describe("id que não estava na fila é descartado", () => {
	it("supressão de id inventado não tira ninguém", () => {
		/**
		 * Um modelo que alucina um id e é obedecido acabou de inventar uma
		 * oportunidade por um caminho lateral.
		 */
		const r = aplicarRevisao(
			fila,
			veredicto({ suppress: [{ id: "inventado", reason: "sei lá" }] }),
		);
		expect(r.fila).toHaveLength(3);
		expect(r.descartes).toEqual([{ id: "inventado", motivo: "nao_estava_na_fila" }]);
		expect(r.supressoes).toEqual([]);
	});

	it("ordem com id inventado não quebra a fila", () => {
		const r = aplicarRevisao(fila, veredicto({ order: ["fantasma", "c", "a"] }));
		expect(r.fila.map((i) => i.id)).toEqual(["c", "a", "b"]);
		expect(r.descartes.map((d) => d.id)).toContain("fantasma");
	});

	it("o descarte é registrado, não engolido", () => {
		const r = aplicarRevisao(fila, veredicto({ enrich: [{ id: "x", note: "nota" }] }));
		expect(r.descartes).toHaveLength(1);
	});
});

describe("supressão", () => {
	it("tira da fila e guarda o motivo", () => {
		/** Sem o motivo, uma supressão errada é invisível: ninguém repara no card
		 * que nunca apareceu. */
		const r = aplicarRevisao(
			fila,
			veredicto({ suppress: [{ id: "b", reason: "Cliente avisou que está viajando." }] }),
		);
		expect(r.fila.map((i) => i.id)).toEqual(["a", "c"]);
		expect(r.supressoes).toHaveLength(1);
		expect(r.supressoes[0]?.motivo).toBe("Cliente avisou que está viajando.");
	});

	it("a supressão guarda o valor que deixou de ser buscado", () => {
		/** É o que permite medir o revisor depois. */
		const r = aplicarRevisao(fila, veredicto({ suppress: [{ id: "a", reason: "x" }] }));
		expect(r.supressoes[0]?.valorEsperadoCents).toBe(500_00);
	});

	it("suprimir duas vezes o mesmo id registra o segundo como descarte", () => {
		const r = aplicarRevisao(
			fila,
			veredicto({
				suppress: [
					{ id: "a", reason: "um" },
					{ id: "a", reason: "dois" },
				],
			}),
		);
		expect(r.supressoes).toHaveLength(1);
		expect(r.descartes[0]?.motivo).toBe("duplicado_no_veredicto");
	});
});

describe("fusão de duplicatas", () => {
	it("mantém um e suprime os outros, com o motivo da fusão", () => {
		const r = aplicarRevisao(
			fila,
			veredicto({ merge: [{ keep: "a", drop: ["b"], reason: "mesma cliente" }] }),
		);
		expect(r.fila.map((i) => i.id)).toEqual(["a", "c"]);
		expect(r.supressoes[0]?.motivo).toMatch(/Fundida com a: mesma cliente/);
	});

	it("fundir consigo mesma não remove nada", () => {
		const r = aplicarRevisao(fila, veredicto({ merge: [{ keep: "a", drop: ["a"], reason: "x" }] }));
		expect(r.fila).toHaveLength(3);
	});

	it("fundir com id inventado descarta em vez de honrar", () => {
		const r = aplicarRevisao(
			fila,
			veredicto({ merge: [{ keep: "a", drop: ["fantasma"], reason: "x" }] }),
		);
		expect(r.fila).toHaveLength(3);
		expect(r.descartes.map((d) => d.id)).toContain("fantasma");
	});
});

describe("reordenação", () => {
	it("a ordem do revisor vale para quem ele nomeou", () => {
		const r = aplicarRevisao(fila, veredicto({ order: ["c", "b"] }));
		expect(r.fila.map((i) => i.id)).toEqual(["c", "b", "a"]);
	});

	it("quem o revisor não mencionou fica atrás, em ordem de valor", () => {
		/**
		 * Reordenar a fila inteira a partir de uma lista parcial jogaria no fim
		 * quem ele simplesmente não citou.
		 */
		const r = aplicarRevisao(fila, veredicto({ order: ["c"] }));
		expect(r.fila.map((i) => i.id)).toEqual(["c", "a", "b"]);
	});

	it("ordem citando alguém suprimido não o ressuscita", () => {
		const r = aplicarRevisao(
			fila,
			veredicto({ suppress: [{ id: "a", reason: "x" }], order: ["a", "c"] }),
		);
		expect(r.fila.map((i) => i.id)).toEqual(["c", "b"]);
	});

	it("sem ordem, a fila fica por valor esperado", () => {
		expect(aplicarRevisao(fila, VEREDICTO_VAZIO).fila.map((i) => i.id)).toEqual(["a", "b", "c"]);
	});
});

describe("o revisor é um passo, não uma dependência", () => {
	it("desligado, a fila sai inteira e ordenada", () => {
		/** Um motor que não roda sem o modelo para quando a OpenAI pisca. */
		const r = semRevisor(fila);
		expect(r.fila.map((i) => i.id)).toEqual(["a", "b", "c"]);
		expect(r.supressoes).toEqual([]);
		expect(r.descartes).toEqual([]);
	});

	it("veredicto vazio é igual a não ter revisor", () => {
		expect(aplicarRevisao(fila, VEREDICTO_VAZIO)).toEqual(semRevisor(fila));
	});

	it("fila vazia não quebra", () => {
		expect(semRevisor([]).fila).toEqual([]);
	});
});

describe("medir o revisor", () => {
	const supressao = (id: string, converteuDepois: boolean): SupressaoComDesfecho => ({
		id,
		clientId: `cli-${id}`,
		especie: "lapsed",
		valorEsperadoCents: 100_00,
		motivo: "x",
		converteuDepois,
	});

	it("conta quantas supressões viraram retorno mesmo assim", () => {
		/**
		 * É o que transforma "acho que o revisor está cortando demais" em número.
		 */
		const d = medirRevisor([supressao("a", true), supressao("b", false), supressao("c", false)]);
		expect(d.converteramMesmoAssim).toBe(1);
		expect(d.taxaDeErro).toBeCloseTo(1 / 3, 6);
		expect(d.valorPerdidoCents).toBe(100_00);
	});

	it("acima do limite, a frase avisa", () => {
		const muitas = Array.from({ length: 10 }, (_, i) => supressao(`s${i}`, i < 5));
		expect(medirRevisor(muitas).explicacao).toMatch(/cortando oportunidade boa/);
	});

	it("dentro do limite, sem alarme", () => {
		const poucas = Array.from({ length: 20 }, (_, i) => supressao(`s${i}`, i < 2));
		const d = medirRevisor(poucas);
		expect(d.taxaDeErro).toBeLessThan(LIMITE_ACEITAVEL_DE_ERRO);
		expect(d.explicacao).not.toMatch(/cortando oportunidade boa/);
	});

	it("sem supressão, não inventa taxa", () => {
		const d = medirRevisor([]);
		expect(d.taxaDeErro).toBe(0);
		expect(d.explicacao).toMatch(/não suprimiu nada/);
	});
});
