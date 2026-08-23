import { describe, expect, it } from "vitest";
import { hashDoConteudo } from "./hash";
import {
	conferirIntegridade,
	prepararCorrecao,
	prepararRegistro,
	type RegistroClinico,
	versaoAtual,
} from "./registro";

const campos = { produto: "Botox 100U", lote: "L-4210", validade: "2027-03-01", quantidade: 20 };

const pedido = {
	clientId: "cli-1",
	attendanceId: "at-1",
	authorId: "prof-1",
	template: "injetavel" as const,
	campos,
};

const registro = (over: Partial<RegistroClinico> & { id: string }): RegistroClinico => {
	const body = over.body ?? { lote: "L-1" };
	return {
		clientId: "cli-1",
		attendanceId: null,
		authorId: "prof-1",
		template: "injetavel",
		body,
		contentHash: hashDoConteudo(body),
		supersedes: null,
		criadoEm: new Date("2026-08-01T10:00:00Z"),
		...over,
	};
};

describe("escrever um registro", () => {
	it("calcula o hash do corpo já normalizado", () => {
		const r = prepararRegistro(pedido);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.registro.contentHash.equals(hashDoConteudo(r.registro.body))).toBe(true);
	});

	it("nasce sem supersedes", () => {
		const r = prepararRegistro(pedido);
		expect(r.ok && r.registro.supersedes).toBeNull();
	});

	it("corpo inválido não vira registro", () => {
		const r = prepararRegistro({ ...pedido, campos: { ...campos, lote: "" } });
		expect(r.ok).toBe(false);
	});
});

describe("corrigir", () => {
	const original = registro({ id: "r1", attendanceId: "at-7", clientId: "cli-9" });

	it("a correção aponta para o original", () => {
		const r = prepararCorrecao(original, "prof-2", { ...campos, lote: "L-9999" });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.registro.supersedes).toBe("r1");
	});

	it("herda cliente e atendimento do original", () => {
		/**
		 * Um dedo errado num formulário não pode mover uma anotação clínica de
		 * prontuário.
		 */
		const r = prepararCorrecao(original, "prof-2", campos);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.registro.clientId).toBe("cli-9");
		expect(r.registro.attendanceId).toBe("at-7");
	});

	it("o autor é quem corrige agora, não quem escreveu antes", () => {
		// A correção é um ato de alguém, e esse alguém tem nome.
		const r = prepararCorrecao(original, "prof-2", campos);
		expect(r.ok && r.registro.authorId).toBe("prof-2");
	});

	it("registro já corrigido não é corrigido de novo", () => {
		/**
		 * Sem isto a cadeia bifurca e "a versão atual" vira pergunta sem
		 * resposta — a pergunta que o prontuário existe para responder.
		 */
		const r = prepararCorrecao(original, "prof-2", campos, true);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect("recusa" in r && r.recusa).toBe("ja_corrigido");
	});

	it("correção com corpo inválido é recusada", () => {
		const r = prepararCorrecao(original, "prof-2", { ...campos, quantidade: "muita" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect("rejeicoes" in r).toBe(true);
	});
});

describe("qual versão vale", () => {
	it("a folha da cadeia", () => {
		const cadeia = [
			registro({ id: "r1" }),
			registro({ id: "r2", supersedes: "r1", criadoEm: new Date("2026-08-02T10:00:00Z") }),
			registro({ id: "r3", supersedes: "r2", criadoEm: new Date("2026-08-03T10:00:00Z") }),
		];
		expect(versaoAtual(cadeia)?.id).toBe("r3");
	});

	it("registro nunca corrigido é ele mesmo", () => {
		expect(versaoAtual([registro({ id: "r1" })])?.id).toBe("r1");
	});

	it("cadeia vazia devolve nulo em vez de explodir", () => {
		expect(versaoAtual([])).toBeNull();
	});

	it("duas cadeias no mesmo cliente: a mais recente ganha", () => {
		const cadeia = [
			registro({ id: "a1", criadoEm: new Date("2026-08-01T10:00:00Z") }),
			registro({ id: "b1", criadoEm: new Date("2026-08-05T10:00:00Z") }),
		];
		expect(versaoAtual(cadeia)?.id).toBe("b1");
	});
});

describe("conferir a integridade", () => {
	it("cadeia intacta não acusa nada", () => {
		expect(conferirIntegridade([registro({ id: "r1" }), registro({ id: "r2" })])).toEqual([]);
	});

	it("linha mexida por fora aparece", () => {
		/**
		 * O ataque que isto detecta é `update` direto no Postgres com o gatilho
		 * desabilitado — nesse caminho a aplicação nunca viu o valor novo.
		 */
		const mexido = registro({ id: "r2" });
		mexido.body = { lote: "L-OUTRO" };

		const divergencias = conferirIntegridade([registro({ id: "r1" }), mexido]);
		expect(divergencias.map((d) => d.id)).toEqual(["r2"]);
	});

	it("reordenar as chaves do corpo não é divergência", () => {
		const r = registro({ id: "r1", body: { lote: "L-1", produto: "Botox" } });
		r.body = { produto: "Botox", lote: "L-1" };
		expect(conferirIntegridade([r])).toEqual([]);
	});
});
