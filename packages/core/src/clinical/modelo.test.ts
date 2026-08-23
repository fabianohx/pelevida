import { describe, expect, it } from "vitest";
import { MODELOS, modeloParaCategoria, validarCorpo } from "./modelo";

const injetavelCompleto = {
	produto: "Botox 100U",
	lote: "L-4210",
	validade: "2027-03-01",
	quantidade: 20,
};

describe("da categoria da clínica para o modelo", () => {
	it("reconhece toxina escrita de vários jeitos", () => {
		for (const c of ["Toxina Botulínica", "toxina", "botox full face", "Preenchimento labial"]) {
			expect(modeloParaCategoria(c)).toBe("injetavel");
		}
	});

	it("reconhece equipamento", () => {
		for (const c of ["Laser CO2", "Radiofrequência microagulhada", "Ultraformer"]) {
			expect(modeloParaCategoria(c)).toBe("energia");
		}
	});

	it("categoria desconhecida cai no geral, não recusa o registro", () => {
		/** Recusar o registro é como se perde a anotação clínica. */
		expect(modeloParaCategoria("Consulta de avaliação")).toBe("geral");
		expect(modeloParaCategoria(null)).toBe("geral");
	});
});

describe("validar o corpo", () => {
	it("corpo completo passa", () => {
		const r = validarCorpo("injetavel", injetavelCompleto);
		expect(r.ok).toBe(true);
	});

	it("lote faltando é rejeitado, com o rótulo que a tela mostra", () => {
		/**
		 * Sem lote, um evento adverso não tem como ser rastreado até o frasco —
		 * e a clínica descobre isso no pior dia possível.
		 */
		const r = validarCorpo("injetavel", { ...injetavelCompleto, lote: "" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.rejeicoes).toEqual([{ campo: "lote", rotulo: "Lote", motivo: "faltando" }]);
	});

	it("quantidade vazia não vira zero", () => {
		/**
		 * `Number("")` é 0, e zero silencioso num campo de dose é o pior tipo de
		 * erro clínico: parece preenchido.
		 */
		const r = validarCorpo("injetavel", { ...injetavelCompleto, quantidade: "" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.rejeicoes[0]?.motivo).toBe("faltando");
	});

	it("quantidade que não é número é rejeitada", () => {
		const r = validarCorpo("injetavel", { ...injetavelCompleto, quantidade: "vinte" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.rejeicoes[0]).toEqual({
			campo: "quantidade",
			rotulo: "Quantidade",
			motivo: "tipo_errado",
		});
	});

	it("vírgula decimal é aceita, que é como se digita aqui", () => {
		const r = validarCorpo("peeling", {
			agente: "Ácido mandélico",
			concentracao: "30,5",
			tempo: 5,
			area: "Face",
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.corpo.concentracao).toBe(30.5);
	});

	it("data em formato errado é rejeitada", () => {
		const r = validarCorpo("injetavel", { ...injetavelCompleto, validade: "01/03/2027" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.rejeicoes[0]?.campo).toBe("validade");
	});

	it("campo opcional vazio some do corpo em vez de virar string vazia", () => {
		/**
		 * Ausência e `""` são a mesma coisa para quem lê e coisas diferentes
		 * para o hash. Deixar as duas conviverem faz dois registros idênticos
		 * terem hashes diferentes.
		 */
		const r = validarCorpo("injetavel", { ...injetavelCompleto, observacao: "" });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect("observacao" in r.corpo).toBe(false);
	});

	it("texto é aparado", () => {
		const r = validarCorpo("geral", { descricao: "  avaliação inicial  " });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.corpo.descricao).toBe("avaliação inicial");
	});

	it("lista aceita texto separado por vírgula", () => {
		const r = validarCorpo("injetavel", { ...injetavelCompleto, pontos: "glabela, têmpora ," });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.corpo.pontos).toEqual(["glabela", "têmpora"]);
	});

	it("campo que o modelo não tem é rejeitado, não guardado calado", () => {
		/** Campo guardado que ninguém sabe ler é campo perdido. */
		const r = validarCorpo("geral", { descricao: "ok", dose: 10 });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.rejeicoes[0]?.motivo).toBe("campo_desconhecido");
	});

	it("todo modelo tem um campo de intercorrência", () => {
		/**
		 * É o campo que ninguém quer preencher e o único que importa quando
		 * algo dá errado. Faltar em um modelo é faltar no que importa.
		 */
		for (const campos of Object.values(MODELOS)) {
			expect(campos.some((c) => c.nome === "intercorrencias")).toBe(true);
		}
	});
});
