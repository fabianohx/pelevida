import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	contemDadoPessoalObvio,
	contemRotuloGenerico,
	contemTermoSensivel,
	GENERIC_TERMS,
	SENSITIVE_TERMS,
	termosSensiveisEm,
} from "./terms";

/**
 * O teste que impede a divergência.
 *
 * `scripts/build_reativacao.py` continua sendo a referência da regra de
 * privacidade, e o Python continua rodando (é o corpo de regressão do motor).
 * Se alguém acrescentar um termo lá e esquecer aqui, o filtro da mensagem e o
 * classificador do acervo passam a discordar — e ninguém percebe, porque os
 * dois continuam "funcionando".
 */

const raiz = new URL("../../../../", import.meta.url);
const python = readFileSync(fileURLToPath(new URL("scripts/build_reativacao.py", raiz)), "utf8");

/** Extrai uma tupla de strings do Python, pelo nome. */
function tuplaPython(nome: string): string[] {
	const m = python.match(new RegExp(`${nome}\\s*=\\s*\\(([\\s\\S]*?)\\)\\n`));
	if (!m?.[1]) throw new Error(`Tupla ${nome} não encontrada em build_reativacao.py`);
	return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1] as string);
}

describe("paridade com o protótipo em Python", () => {
	it("SENSITIVE_TERMS é exatamente SENSIVEL", () => {
		expect([...SENSITIVE_TERMS].sort()).toEqual(tuplaPython("SENSIVEL").sort());
	});

	it("GENERIC_TERMS é exatamente GENERICO", () => {
		expect([...GENERIC_TERMS].sort()).toEqual(tuplaPython("GENERICO").sort());
	});
});

describe("detecção", () => {
	it.each([
		"TIRZEPATIDA 5MG",
		"Protocolo de emagrecimento",
		"CRIOMODELAGEM ABDOMEN",
		"aplicação de enzimas",
		"controle de peso",
	])("acha o termo em %j", (texto) => {
		expect(contemTermoSensivel(texto)).toBe(true);
	});

	it.each(["Botox", "Radiofrequência facial", "Limpeza de pele", "Microagulhamento"])(
		"não acusa %j",
		(texto) => {
			expect(contemTermoSensivel(texto)).toBe(false);
		},
	);

	it("não diferencia maiúscula", () => {
		expect(contemTermoSensivel("tirzepatida")).toBe(true);
		expect(contemTermoSensivel("TIRZEPATIDA")).toBe(true);
	});

	it("diz qual termo bateu, para explicar a classificação", () => {
		// Sem isto, a clínica vê "documento sensível" e não sabe o que tirar.
		expect(termosSensiveisEm("Pacote de EMAGRECIMENTO com GORDURA localizada")).toEqual([
			"EMAGRE",
			"GORDURA",
		]);
	});

	it("rótulo genérico é reconhecido, e não é o mesmo que sensível", () => {
		expect(contemRotuloGenerico("Plano Anual")).toBe(true);
		expect(contemTermoSensivel("Plano Anual")).toBe(false);
	});
});

describe("dado pessoal óbvio", () => {
	it.each([
		["CPF 529.982.247-25 da paciente", "CPF pontuado"],
		["cpf 52998224725", "CPF sem pontuação"],
		["contato (31) 99999-8888", "telefone com DDD"],
		["nascida em 14/03/1988", "data de nascimento"],
	])("acha em %j (%s)", (texto) => {
		expect(contemDadoPessoalObvio(texto)).toBe(true);
	});

	it.each(["Protocolo padrão de radiofrequência", "Tabela de preços 2026", "Sessão de 60 minutos"])(
		"não acusa %j",
		(texto) => {
			expect(contemDadoPessoalObvio(texto)).toBe(false);
		},
	);
});
