import { describe, expect, it } from "vitest";
import { type EstadoDeContato, podeReceberMensagem } from "./consentimento";

const ok: EstadoDeContato = {
	consentContact: true,
	optedOutAt: null,
	anonymizedAt: null,
	phoneE164: "+5531999998888",
};

describe("pré-condição de contato", () => {
	it("com consentimento e telefone, pode", () => {
		expect(podeReceberMensagem(ok)).toMatchObject({ pode: true, motivo: null });
	});

	it("sem consentimento, não pode", () => {
		// É a pré-condição que o guarda-corpo lê. Sem ela, nem confirmação de
		// horário sai.
		expect(podeReceberMensagem({ ...ok, consentContact: false })).toMatchObject({
			pode: false,
			motivo: "sem_consentimento",
		});
	});

	it("quem pediu para sair não recebe, e é definitivo", () => {
		expect(podeReceberMensagem({ ...ok, optedOutAt: new Date() })).toMatchObject({
			pode: false,
			motivo: "opt_out",
		});
	});

	it("opt-out vence consentimento, mesmo com a caixinha marcada", () => {
		/**
		 * A ordem das checagens é o teste. Se `sem_consentimento` viesse antes,
		 * uma pessoa que saiu **e** perdeu o consentimento apareceria como
		 * "falta autorização" — e alguém marcaria a caixinha de novo achando que
		 * resolveu, voltando a mandar mensagem para quem pediu para sair.
		 */
		const saiuEsemConsentimento: EstadoDeContato = {
			...ok,
			consentContact: false,
			optedOutAt: new Date(),
		};
		expect(podeReceberMensagem(saiuEsemConsentimento).motivo).toBe("opt_out");
	});

	it("anonimizada não recebe, mesmo com consentimento antigo", () => {
		expect(podeReceberMensagem({ ...ok, anonymizedAt: new Date() })).toMatchObject({
			pode: false,
			motivo: "anonimizada",
		});
	});

	it("sem telefone é ausência de canal, não bloqueio de privacidade", () => {
		expect(podeReceberMensagem({ ...ok, phoneE164: null }).motivo).toBe("sem_telefone");
	});

	it("toda explicação é legível por quem trabalha na recepção", () => {
		const casos: EstadoDeContato[] = [
			ok,
			{ ...ok, consentContact: false },
			{ ...ok, optedOutAt: new Date() },
			{ ...ok, anonymizedAt: new Date() },
			{ ...ok, phoneE164: null },
		];
		for (const c of casos) {
			const v = podeReceberMensagem(c);
			expect(v.explicacao.length).toBeGreaterThan(10);
			expect(v.explicacao).not.toMatch(/null|consent_contact|opted_out|LGPD art/i);
		}
	});
});
