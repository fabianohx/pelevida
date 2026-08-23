import { describe, expect, it } from "vitest";
import { montarCadeias, versaoVigente } from "./cadeia";
import type { RegistroClinico } from "./registro";

function registro(id: string, supersedes: string | null = null, minuto = 0): RegistroClinico {
	return {
		id,
		clientId: "c1",
		attendanceId: null,
		authorId: "u1",
		template: "geral",
		body: { nota: id },
		contentHash: new Uint8Array(),
		supersedes,
		criadoEm: new Date(Date.UTC(2026, 7, 22, 14, minuto)),
	};
}

describe("as cadeias de correção", () => {
	it("registro sem correção é uma cadeia de um", () => {
		const c = montarCadeias([registro("a")]);
		expect(c).toHaveLength(1);
		expect(c[0]).toHaveLength(1);
	});

	/** O critério: a correção aparece **sob** o que ela corrige, em ordem. */
	it("três versões viram uma cadeia de três, na ordem", () => {
		const c = montarCadeias([registro("a"), registro("b", "a", 10), registro("c", "b", 20)]);

		expect(c).toHaveLength(1);
		expect(c[0]?.map((r) => r.id)).toEqual(["a", "b", "c"]);
		expect(versaoVigente(c[0] as RegistroClinico[]).id).toBe("c");
	});

	it("registros independentes não se misturam", () => {
		const c = montarCadeias([registro("a"), registro("x"), registro("b", "a", 10)]);

		expect(c.map((cadeia) => cadeia.map((r) => r.id))).toEqual([["a", "b"], ["x"]]);
	});

	/**
	 * A armadilha. Filtrar raiz só por `supersedes === null` some com a correção
	 * cujo original não veio na consulta — um registro clínico desaparecendo da
	 * tela, sem erro nenhum.
	 */
	it("correção órfã continua visível", () => {
		const c = montarCadeias([registro("b", "nao-veio-na-consulta")]);

		expect(c).toHaveLength(1);
		expect(c[0]?.map((r) => r.id)).toEqual(["b"]);
	});

	it("nada some: toda linha aparece em alguma cadeia", () => {
		const entrada = [
			registro("a"),
			registro("b", "a", 10),
			registro("x"),
			registro("y", "orfao", 5),
			registro("c", "b", 20),
		];

		const ids = montarCadeias(entrada)
			.flat()
			.map((r) => r.id)
			.sort();
		expect(ids).toEqual(entrada.map((r) => r.id).sort());
	});

	/** Um laço infinito numa tela de prontuário é o pior lugar para descobrir um ciclo. */
	it("um ciclo não trava a tela", () => {
		const a = registro("a", "b");
		const b = registro("b", "a", 10);

		const c = montarCadeias([a, b]);
		expect(c.flat().length).toBeLessThanOrEqual(4);
	});

	it("lista vazia dá zero cadeias", () => {
		expect(montarCadeias([])).toEqual([]);
	});
});
