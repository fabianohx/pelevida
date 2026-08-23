import { describe, expect, it } from "vitest";
import {
	conferirModelo,
	type ModeloDeDocumento,
	prometeResultado,
	renderizar,
	validarModelo,
} from "./documento";

const modelo = (over: Partial<Omit<ModeloDeDocumento, "id" | "versao">> = {}) => ({
	especie: "consent" as const,
	titulo: "Termo de consentimento",
	corpoMd: "Eu, {{cliente.nome}}, autorizo {{servico.nome}} em {{data.hoje}}.",
	ativo: true,
	...over,
});

describe("conferir o modelo", () => {
	it("lista os marcadores usados", () => {
		const c = conferirModelo(modelo().corpoMd);
		expect(c.usados.sort()).toEqual(["cliente.nome", "data.hoje", "servico.nome"]);
		expect(c.desconhecidos).toEqual([]);
	});

	it("marcador inventado é acusado", () => {
		/** `{{cliente.rg}}` sairia literalmente no papel que ela vai assinar. */
		const c = conferirModelo("Eu, {{cliente.rg}}, autorizo.");
		expect(c.desconhecidos).toEqual([{ marcador: "cliente.rg" }]);
	});

	it("espaço dentro das chaves é aceito", () => {
		expect(conferirModelo("{{ cliente.nome }}").usados).toEqual(["cliente.nome"]);
	});

	it("o mesmo marcador duas vezes conta uma", () => {
		expect(conferirModelo("{{cliente.nome}} e {{cliente.nome}}").usados).toHaveLength(1);
	});

	it("modelo com marcador inventado é recusado ao salvar", () => {
		const r = validarModelo(modelo({ corpoMd: "Oi {{cliente.rg}}" }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.mensagem).toMatch(/sairia assim no papel/);
	});

	it("modelo vazio e sem título são recusados", () => {
		const r = validarModelo(modelo({ titulo: " ", corpoMd: "  " }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas.map((x) => x.motivo).sort()).toEqual(["sem_corpo", "sem_titulo"]);
	});
});

describe("renderizar", () => {
	const valores = {
		"cliente.nome": "Ana Souza",
		"servico.nome": "Radiofrequência",
		"data.hoje": "22 de agosto de 2026",
	};

	it("preenche os marcadores", () => {
		const r = renderizar(modelo().corpoMd, valores);
		expect(r.ok && r.corpo).toBe(
			"Eu, Ana Souza, autorizo Radiofrequência em 22 de agosto de 2026.",
		);
	});

	it("valor faltando recusa, em vez de deixar o marcador no texto", () => {
		/**
		 * Um termo com `{{cliente.nome}}` impresso não tem valor jurídico; com o
		 * nome em branco é pior, porque parece pronto.
		 */
		const r = renderizar(modelo().corpoMd, { "cliente.nome": "Ana" });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.faltando.map((f) => f.marcador).sort()).toEqual(["data.hoje", "servico.nome"]);
	});

	it("valor em branco conta como faltando", () => {
		const r = renderizar("{{cliente.nome}}", { "cliente.nome": "   " });
		expect(r.ok).toBe(false);
	});

	it("um valor que contém chaves não vira marcador", () => {
		/** Nome de cliente não deveria conseguir injetar campo. */
		const r = renderizar("Eu, {{cliente.nome}}, autorizo.", {
			"cliente.nome": "{{clinica.nome}}",
		});
		expect(r.ok && r.corpo).toBe("Eu, {{clinica.nome}}, autorizo.");
	});

	it("modelo sem marcador nenhum renderiza igual", () => {
		expect(renderizar("Texto fixo.", {})).toEqual({ ok: true, corpo: "Texto fixo." });
	});
});

describe("promessa de resultado", () => {
	it("acusa a promessa", () => {
		/**
		 * CFM 2.336/2023. Termo de consentimento é o pior lugar para a promessa
		 * aparecer: é o documento em que a clínica explica riscos.
		 */
		for (const t of [
			"Garantimos o resultado.",
			"Resultado garantido em 30 dias.",
			"100% de eficácia.",
			"Procedimento sem risco.",
		]) {
			expect(prometeResultado(t)).toBe(true);
		}
	});

	it("texto de risco normal não é acusado", () => {
		expect(prometeResultado("Podem ocorrer edema e hematoma nos primeiros dias.")).toBe(false);
	});
});
