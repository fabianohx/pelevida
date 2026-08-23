import { describe, expect, it } from "vitest";
import { clientSchema, serviceSchema, validarCliente } from "./schemas";

/**
 * O que estes testes existem para impedir.
 *
 * `form.get("campo")` devolve `null` quando o campo não está no formulário, e
 * `z.optional()` só aceita `undefined`. Um serviço deixou de ser cadastrado por
 * causa disso, com a mensagem "Invalid input" apontando para `category` — um
 * campo que a tela nem mostra. O bug era invisível na tela e óbvio no log.
 */

/** Como um `FormData` chega de verdade: ausente é `null`, vazio é `""`. */
const comoFormData = (o: Record<string, unknown>) => o;

describe("clientSchema aceita o que um formulário manda", () => {
	it("campo ausente vem como null e não quebra", () => {
		const r = clientSchema.safeParse(
			comoFormData({ name: "Maria Souza", phone: null, cpf: null, birthDate: null }),
		);
		expect(r.success).toBe(true);
		expect(r.data).toMatchObject({ name: "Maria Souza", phone: null, cpf: null });
	});

	it("campo vazio vira null, não string vazia", () => {
		const r = clientSchema.parse(
			comoFormData({ name: "Maria", phone: "", cpf: "", birthDate: "" }),
		);
		expect(r).toMatchObject({ phone: null, cpf: null, birthDate: null });
	});

	it("normaliza telefone e CPF no parse, não depois", () => {
		const r = clientSchema.parse(
			comoFormData({ name: "Maria", phone: "(31) 99999-8888", cpf: "529.982.247-25" }),
		);
		expect(r.phone).toBe("+5531999998888");
		expect(r.cpf).toBe("52998224725");
	});

	it("sem consentimento por padrão", () => {
		// O guarda-corpo bloqueia mensagem sem isto; o padrão tem que ser o
		// conservador, e não o conveniente.
		expect(clientSchema.parse(comoFormData({ name: "Maria" })).consentContact).toBe(false);
	});
});

describe("validarCliente distingue vazio de errado", () => {
	it("telefone inválido dá mensagem, não silêncio", () => {
		const r = validarCliente({ name: "Maria", phone: "99999" });
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.erros.phone).toMatch(/DDD/);
	});

	it("telefone ausente é legítimo", () => {
		expect(validarCliente({ name: "Maria" }).ok).toBe(true);
	});

	it("CPF inválido dá mensagem", () => {
		const r = validarCliente({ name: "Maria", cpf: "111.111.111-11" });
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.erros.cpf).toBe("CPF inválido.");
	});

	it("nome curto demais é recusado", () => {
		const r = validarCliente({ name: "M" });
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.erros.name).toMatch(/curto/);
	});
});

describe("serviceSchema aceita o que a tela de serviço manda", () => {
	const base = {
		name: "TOXINA BOTULINICA - BOTOX (APLIC)",
		displayName: "Botox",
		durationMinutes: "60",
		priceCents: 120000,
		category: null, // a tela não tem este campo
		returnIntervalDays: "120",
		intervalSource: "clinical",
		privacyClass: "public",
		active: true,
	};

	it("category ausente não invalida o cadastro", () => {
		// Este é o caso exato que quebrou.
		const r = serviceSchema.safeParse(base);
		expect(r.success).toBe(true);
	});

	it("guarda os três campos que o motor consome", () => {
		const r = serviceSchema.parse(base);
		expect(r).toMatchObject({
			displayName: "Botox",
			returnIntervalDays: 120,
			intervalSource: "clinical",
			privacyClass: "public",
		});
	});

	it("retorno vazio vira null, e não zero", () => {
		/**
		 * `z.coerce.number()` transforma `""` em zero. Zero dia de retorno faria
		 * o motor cobrar a volta da cliente todo dia — e "sem ciclo" é uma
		 * resposta legítima para massagem e limpeza de pele.
		 */
		expect(serviceSchema.parse({ ...base, returnIntervalDays: "" }).returnIntervalDays).toBeNull();
		expect(
			serviceSchema.parse({ ...base, returnIntervalDays: null }).returnIntervalDays,
		).toBeNull();
	});

	it("sem fonte de intervalo, assume que foi a clínica que definiu", () => {
		expect(serviceSchema.parse({ ...base, intervalSource: null }).intervalSource).toBe("clinic");
	});

	it("privacidade sem valor é 'public', porque o padrão tem que ser explícito", () => {
		expect(serviceSchema.parse({ ...base, privacyClass: null }).privacyClass).toBe("public");
	});

	it("privacidade aceita sensitive", () => {
		expect(serviceSchema.parse({ ...base, privacyClass: "sensitive" }).privacyClass).toBe(
			"sensitive",
		);
	});

	it("recusa valor de privacidade inventado", () => {
		expect(serviceSchema.safeParse({ ...base, privacyClass: "talvez" }).success).toBe(false);
	});

	it("recusa duração absurda", () => {
		expect(serviceSchema.safeParse({ ...base, durationMinutes: "1" }).success).toBe(false);
		expect(serviceSchema.safeParse({ ...base, durationMinutes: "9999" }).success).toBe(false);
	});
});
