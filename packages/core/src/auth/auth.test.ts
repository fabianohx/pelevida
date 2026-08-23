import { describe, expect, it } from "vitest";
import { fakeVerify, hashPassword, verifyPassword } from "./password";
import { actionsOf, assertCan, can, ForbiddenError, isRole, ROLES } from "./roles";
import { signSession, switchTenant, verifySession } from "./session";

describe("senha", () => {
	it("aceita a senha certa", async () => {
		const h = await hashPassword("ludmilla estética 2026");
		await expect(verifyPassword("ludmilla estética 2026", h)).resolves.toBe(true);
	});

	it("recusa a errada", async () => {
		const h = await hashPassword("senha-boa");
		await expect(verifyPassword("senha-ruim", h)).resolves.toBe(false);
	});

	it("dois hashes da mesma senha são diferentes", async () => {
		// Sal por senha: sem isso, duas pessoas com a mesma senha ficam com o
		// mesmo hash e uma tabela pronta resolve as duas de uma vez.
		expect(await hashPassword("igual")).not.toBe(await hashPassword("igual"));
	});

	it("normaliza unicode, senão a mesma senha digitada em outro teclado falha", async () => {
		// "é" pode vir como um code point ou como e + acento combinante.
		const h = await hashPassword("café");
		await expect(verifyPassword("café", h)).resolves.toBe(true);
	});

	it("guarda os parâmetros junto, para poder endurecer depois", async () => {
		const h = await hashPassword("x");
		expect(h.split("$").slice(0, 4)).toEqual(["scrypt", "32768", "8", "1"]);
	});

	it.each([
		["", "vazio"],
		["nada-a-ver", "sem separador"],
		["argon2$1$2$3$4$5", "outro algoritmo"],
		["scrypt$a$b$c$d$e", "parâmetros não numéricos"],
		["scrypt$32768$8$1$$", "sal e hash vazios"],
	])("hash malformado (%s) devolve false em vez de estourar", async (guardado) => {
		// Registro corrompido não pode virar 500 na tela de login: 500 só num
		// e-mail conta ao atacante que aquele e-mail existe.
		await expect(verifyPassword("qualquer", guardado)).resolves.toBe(false);
	});

	it("fakeVerify existe para o e-mail inexistente custar o mesmo", async () => {
		const t0 = performance.now();
		await fakeVerify();
		const gastoFalso = performance.now() - t0;

		const h = await hashPassword("x");
		const t1 = performance.now();
		await verifyPassword("y", h);
		const gastoReal = performance.now() - t1;

		// Mesma ordem de grandeza é o que importa; igualdade seria ruído.
		expect(gastoFalso).toBeGreaterThan(gastoReal / 10);
	});
});

describe("papéis", () => {
	it("o dono pode tudo", () => {
		for (const a of actionsOf("owner")) expect(can("owner", a)).toBe(true);
	});

	it("a recepção não lê prontuário", () => {
		// Quem mais usa o sistema é quem menos precisa do dado clínico.
		expect(can("receptionist", "clinical.read")).toBe(false);
		expect(can("receptionist", "clinical.write")).toBe(false);
	});

	it("a recepção aprova mensagem do Radar", () => {
		expect(can("receptionist", "radar.act")).toBe(true);
	});

	it("o profissional não vê dinheiro", () => {
		expect(can("professional", "finance.read")).toBe(false);
		expect(can("professional", "pos.sell")).toBe(false);
	});

	it("só o dono gerencia usuário e configura a clínica", () => {
		for (const r of ROLES) {
			expect(can(r, "users.manage")).toBe(r === "owner");
			expect(can(r, "clinic.settings")).toBe(r === "owner");
		}
	});

	it("ninguém além do dono e do gerente mexe em agente", () => {
		expect(can("receptionist", "agents.write")).toBe(false);
		expect(can("professional", "agents.read")).toBe(false);
	});

	it("assertCan lança com papel e ação na mensagem", () => {
		expect(() => assertCan("professional", "finance.read")).toThrow(ForbiddenError);
		expect(() => assertCan("professional", "finance.read")).toThrow(/professional.*finance.read/);
	});

	it("isRole rejeita string qualquer", () => {
		expect(isRole("owner")).toBe(true);
		expect(isRole("admin")).toBe(false);
		expect(isRole("")).toBe(false);
	});
});

describe("sessão", () => {
	const SEGREDO = "segredo-de-teste-bem-comprido-para-nao-ser-adivinhado";

	it("ida e volta", () => {
		const t = signSession({ userId: "u1", tenantId: "c1" }, SEGREDO);
		expect(verifySession(t, SEGREDO)).toMatchObject({ userId: "u1", tenantId: "c1" });
	});

	it("assinatura de outro segredo não passa", () => {
		const t = signSession({ userId: "u1", tenantId: "c1" }, SEGREDO);
		expect(verifySession(t, "outro-segredo")).toBeNull();
	});

	it("payload adulterado não passa", () => {
		const t = signSession({ userId: "u1", tenantId: "c1" }, SEGREDO);
		const [corpo, assinatura] = t.split(".");
		const adulterado = Buffer.from(
			JSON.stringify({ userId: "u1", tenantId: "OUTRA", iat: 1, exp: 9_999_999_999 }),
		).toString("base64url");
		expect(corpo).not.toBe(adulterado);
		expect(verifySession(`${adulterado}.${assinatura}`, SEGREDO)).toBeNull();
	});

	it("expirado não passa", () => {
		const t = signSession({ userId: "u1", tenantId: null }, SEGREDO, 0);
		expect(verifySession(t, SEGREDO, 13 * 60 * 60 * 1000)).toBeNull();
	});

	it.each([
		["", "vazio"],
		["semponto", "sem separador"],
		[".", "só o ponto"],
		["aaa.bbb", "base64 sem sentido"],
		["e30.", "assinatura vazia"],
	])("token malformado (%s) devolve null, não exceção", (t) => {
		expect(verifySession(t, SEGREDO)).toBeNull();
	});

	it("token ausente devolve null", () => {
		expect(verifySession(undefined, SEGREDO)).toBeNull();
	});

	it("trocar de clínica mantém o usuário e não renova a validade", () => {
		const t = signSession({ userId: "u1", tenantId: "c1" }, SEGREDO, 1_000_000);
		const antes = verifySession(t, SEGREDO, 1_000_000);
		if (!antes) throw new Error("sessão devia valer");

		const novo = switchTenant(antes, "c2", SEGREDO);
		const depois = verifySession(novo, SEGREDO, 1_000_000);

		expect(depois).toMatchObject({ userId: "u1", tenantId: "c2" });
		// Trocar de clínica não pode virar sessão eterna para quem clica.
		expect(depois?.exp).toBe(antes.exp);
	});

	it("o shard não entra no token", () => {
		// É o que permite mover uma clínica de shard embaixo de uma sessão
		// aberta sem derrubar ninguém.
		const t = signSession({ userId: "u1", tenantId: "c1" }, SEGREDO);
		const corpo = JSON.parse(Buffer.from(t.split(".")[0] as string, "base64url").toString());
		expect(Object.keys(corpo).sort()).toEqual(["exp", "iat", "tenantId", "userId"]);
	});
});
