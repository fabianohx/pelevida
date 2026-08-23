import { describe, expect, it } from "vitest";
import {
	apenasDigitos,
	formatCNPJ,
	formatCPF,
	isValidCNPJ,
	isValidCPF,
	normalizeCPF,
} from "./documento";
import { formatPhoneBR, normalizePhoneBR, toE164BR } from "./telefone";

describe("CPF", () => {
	it.each(["529.982.247-25", "52998224725", "111.444.777-35", "11144477735", "398.117.240-08"])(
		"aceita %s",
		(cpf) => {
			expect(isValidCPF(cpf)).toBe(true);
		},
	);

	it.each([
		["529.982.247-24", "segundo dígito errado"],
		["529.982.247-15", "primeiro dígito errado"],
		["5299822472", "dez dígitos"],
		["529982247250", "doze dígitos"],
		["", "vazio"],
		["abcdefghijk", "letras"],
	])("recusa %s (%s)", (cpf) => {
		expect(isValidCPF(cpf)).toBe(false);
	});

	it.each([
		"00000000000",
		"11111111111",
		"22222222222",
		"33333333333",
		"44444444444",
		"55555555555",
		"66666666666",
		"77777777777",
		"88888888888",
		"99999999999",
	])("recusa o repetido %s, que passa na conta mas não é de ninguém", (cpf) => {
		// É o que aparece quando alguém segura a tecla até o campo encher.
		expect(isValidCPF(cpf)).toBe(false);
	});

	it("formata e desformata", () => {
		expect(formatCPF("52998224725")).toBe("529.982.247-25");
		expect(apenasDigitos("529.982.247-25")).toBe("52998224725");
	});

	it("formatCPF devolve a entrada quando não é CPF", () => {
		expect(formatCPF("123")).toBe("123");
	});

	it("normalizeCPF guarda só dígitos, e null quando inválido", () => {
		// O banco tem unique em `cpf`: com e sem ponto seriam duas linhas para
		// a mesma pessoa.
		expect(normalizeCPF("529.982.247-25")).toBe("52998224725");
		expect(normalizeCPF("529.982.247-24")).toBeNull();
		expect(normalizeCPF("")).toBeNull();
		expect(normalizeCPF(null)).toBeNull();
	});
});

describe("CNPJ", () => {
	it.each(["11.222.333/0001-81", "11222333000181", "04.252.011/0001-10"])("aceita %s", (cnpj) => {
		expect(isValidCNPJ(cnpj)).toBe(true);
	});

	it.each(["11.222.333/0001-82", "1122233300018", "00000000000000", "11111111111111"])(
		"recusa %s",
		(cnpj) => {
			expect(isValidCNPJ(cnpj)).toBe(false);
		},
	);

	it("formata", () => {
		expect(formatCNPJ("11222333000181")).toBe("11.222.333/0001-81");
	});
});

describe("telefone", () => {
	it.each([
		["(31) 99999-8888", "+5531999998888"],
		["31999998888", "+5531999998888"],
		["+55 31 99999-8888", "+5531999998888"],
		["5531999998888", "+5531999998888"],
		["005531999998888", "+5531999998888"],
		["031 99999-8888", "+5531999998888"],
	])("normaliza %s para %s", (entrada, esperado) => {
		// Três grafias do mesmo número são três pessoas para qualquer consulta,
		// e a mais cara é a que manda mensagem para quem pediu para sair.
		expect(toE164BR(entrada)).toBe(esperado);
	});

	it("aceita fixo de dez dígitos", () => {
		const r = normalizePhoneBR("(31) 3333-4444");
		expect(r).toMatchObject({ e164: "+553133334444", exibicao: "(31) 3333-4444", movel: false });
	});

	it("marca celular", () => {
		expect(normalizePhoneBR("31999998888")?.movel).toBe(true);
	});

	it.each([
		["999998888", "sem DDD"],
		["(00) 99999-8888", "DDD inexistente"],
		["(20) 99999-8888", "DDD inexistente"],
		["(31) 89999-8888", "celular de 11 dígitos sem o 9"],
		["(31) 1234-5678", "fixo começando com 1"],
		["(31) 9999-8888", "fixo começando com 9"],
		["3199999888", "dígitos a menos"],
		["319999988889", "dígitos a mais"],
		["", "vazio"],
		["não é telefone", "texto"],
	])("recusa %s (%s)", (entrada) => {
		expect(toE164BR(entrada)).toBeNull();
	});

	it("nunca adivinha DDD", () => {
		// Escolher o DDD da clínica transformaria erro de digitação em mensagem
		// para um estranho em outro estado.
		expect(normalizePhoneBR("99999-8888")).toBeNull();
	});

	it("celular antigo de dez dígitos é recusado, não completado", () => {
		/**
		 * `8888-7777` e `9999-8888` com dez dígitos eram celular antes do nono
		 * dígito. Nenhum deles existe hoje — a portabilidade acabou em 2016. Um
		 * número assim em 2026 é erro de digitação, e completar o 9 sozinho
		 * seria inventar um telefone que pode ser de outra pessoa.
		 */
		expect(normalizePhoneBR("(31) 8888-7777")).toBeNull();
		expect(normalizePhoneBR("(31) 9999-8888")).toBeNull();
	});

	it("formata para exibição a partir do que está no banco", () => {
		expect(formatPhoneBR("+5531999998888")).toBe("(31) 99999-8888");
		expect(formatPhoneBR(null)).toBe("");
	});

	it("normalizar duas vezes dá o mesmo resultado", () => {
		const uma = toE164BR("(31) 99999-8888");
		expect(toE164BR(uma)).toBe(uma);
	});
});
