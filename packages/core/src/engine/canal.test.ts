import { describe, expect, it } from "vitest";
import {
	CATEGORIA_DA_ESPECIE,
	DESCONEXOES_ATE_SUSPEITAR,
	type EstadoDoCanal,
	INTERVALO_MAX_MS,
	INTERVALO_MIN_MS,
	intervaloEntreEnvios,
	JANELA_LIVRE_HORAS,
	lerDesconexao,
	limiteDoDia,
	podeEnviar,
	precisaDeTemplate,
	RAMPA_DE_AQUECIMENTO,
	TETO_DIARIO,
} from "./canal";
import type { EspecieDeOportunidade } from "./detectores";

const canal = (over: Partial<EstadoDoCanal> = {}): EstadoDoCanal => ({
	especie: "whatsapp_qr",
	diasDeVida: 30,
	enviadasHoje: 0,
	suspenso: false,
	riscoAceitoEm: new Date("2026-08-01"),
	...over,
});

describe("a categoria do template", () => {
	it("o que a cliente contratou é utilitário", () => {
		/** Classificar oferta como utilitária derruba a conta na Meta. */
		for (const e of ["return_due", "idle_credit", "plan_expiring", "post_procedure"] as const) {
			expect(CATEGORIA_DA_ESPECIE[e]).toBe("utility");
		}
	});

	it("trazer de volta é marketing, por mais gentil que seja o texto", () => {
		for (const e of ["lapsed", "first_visit_risk", "birthday", "schedule_gap"] as const) {
			expect(CATEGORIA_DA_ESPECIE[e]).toBe("marketing");
		}
	});

	it("toda espécie tem categoria", () => {
		/** Espécie sem categoria viraria `undefined` no corpo da chamada à Meta. */
		const todas: EspecieDeOportunidade[] = [
			"return_due",
			"lapsed",
			"first_visit_risk",
			"idle_credit",
			"plan_expiring",
			"birthday",
			"post_procedure",
			"schedule_gap",
		];
		for (const e of todas) expect(CATEGORIA_DA_ESPECIE[e]).toBeTruthy();
	});
});

describe("a janela de 24 horas", () => {
	it("conta desde a mensagem DA CLIENTE", () => {
		/** O erro clássico é contar desde a nossa. Aparece como template recusado. */
		expect(precisaDeTemplate(JANELA_LIVRE_HORAS - 1)).toBe(false);
		expect(precisaDeTemplate(JANELA_LIVRE_HORAS)).toBe(true);
	});

	it("cliente que nunca escreveu exige template", () => {
		expect(precisaDeTemplate(null)).toBe(true);
	});
});

describe("a rampa de aquecimento", () => {
	it("o primeiro dia é curto", () => {
		/** Número novo mandando duzentas no primeiro dia é banido no primeiro dia. */
		expect(limiteDoDia(0)).toBe(10);
	});

	it("cresce dia a dia", () => {
		for (let i = 1; i < RAMPA_DE_AQUECIMENTO.length; i++) {
			expect(limiteDoDia(i)).toBeGreaterThan(limiteDoDia(i - 1));
		}
	});

	it("depois da rampa, o teto é fixo", () => {
		expect(limiteDoDia(RAMPA_DE_AQUECIMENTO.length)).toBe(TETO_DIARIO);
		expect(limiteDoDia(999)).toBe(TETO_DIARIO);
	});

	it("o canal em aquecimento diz que está aquecendo, não que deu erro", () => {
		const r = podeEnviar(canal({ diasDeVida: 0, enviadasHoje: 10 }));
		expect(r.pode).toBe(false);
		if (r.pode) return;
		expect(r.motivo).toBe("aquecendo");
		expect(r.mensagem).toMatch(/Amanhã sobe/);
	});

	it("passado o limite normal, é limite e não aquecimento", () => {
		const r = podeEnviar(canal({ diasDeVida: 100, enviadasHoje: TETO_DIARIO }));
		expect(r.pode === false && r.motivo).toBe("limite_do_dia");
	});

	it("o canal oficial não tem rampa nossa", () => {
		/** A Meta faz o controle dela; inventar uma nossa atrasa mensagem legítima. */
		const r = podeEnviar(canal({ especie: "whatsapp_cloud", diasDeVida: 0, enviadasHoje: 500 }));
		expect(r.pode).toBe(true);
	});
});

describe("o intervalo entre envios", () => {
	it("é sorteado dentro da faixa", () => {
		/** Cadência exata é a assinatura mais óbvia de um robô. */
		expect(intervaloEntreEnvios(0)).toBe(INTERVALO_MIN_MS);
		expect(intervaloEntreEnvios(1)).toBe(INTERVALO_MAX_MS);
		expect(intervaloEntreEnvios(0.5)).toBeGreaterThan(INTERVALO_MIN_MS);
		expect(intervaloEntreEnvios(0.5)).toBeLessThan(INTERVALO_MAX_MS);
	});

	it("sorteio fora da faixa não estoura o intervalo", () => {
		expect(intervaloEntreEnvios(-5)).toBe(INTERVALO_MIN_MS);
		expect(intervaloEntreEnvios(99)).toBe(INTERVALO_MAX_MS);
	});

	it("dois sorteios diferentes dão intervalos diferentes", () => {
		expect(intervaloEntreEnvios(0.2)).not.toBe(intervaloEntreEnvios(0.8));
	});
});

describe("sem aceite de risco, o QR não envia", () => {
	it("nem uma mensagem", () => {
		const r = podeEnviar(canal({ riscoAceitoEm: null }));
		expect(r.pode).toBe(false);
		if (r.pode) return;
		expect(r.motivo).toBe("sem_aceite_de_risco");
	});

	it("o canal oficial não precisa de aceite", () => {
		expect(podeEnviar(canal({ especie: "whatsapp_cloud", riscoAceitoEm: null })).pode).toBe(true);
	});

	it("canal suspenso não envia, mesmo com aceite", () => {
		expect(podeEnviar(canal({ suspenso: true })).pode).toBe(false);
	});
});

describe("ler a desconexão", () => {
	it("401 e 403 são banimento", () => {
		for (const codigo of [401, 403]) {
			const r = lerDesconexao({ codigo, mensagem: "connection closed", seguidas: 1 });
			expect(r.banimento).toBe(true);
		}
	});

	it("a mensagem para a clínica não promete recuperação", () => {
		/**
		 * Número banido não volta, e "vamos tentar reconectar" adia a decisão que
		 * ela precisa tomar hoje.
		 */
		const r = lerDesconexao({ codigo: 403, mensagem: "banned", seguidas: 1 });
		if (!r.banimento) throw new Error("esperava banimento");
		expect(r.mensagemParaAClinica).toMatch(/não são recuperados/);
		expect(r.mensagemParaAClinica).not.toMatch(/tentar de novo|reconectando|aguarde/i);
	});

	it("a mensagem para a clínica não tem jargão; a nossa tem o código", () => {
		const r = lerDesconexao({ codigo: 401, mensagem: "logged out", seguidas: 1 });
		if (!r.banimento) throw new Error("esperava banimento");
		expect(r.mensagemParaAClinica).not.toMatch(/401|logged out/);
		expect(r.mensagemParaNos).toMatch(/401/);
	});

	it("queda comum manda reconectar", () => {
		const r = lerDesconexao({ codigo: 500, mensagem: "socket hangup", seguidas: 1 });
		expect(r.banimento === false && r.reconectar).toBe(true);
	});

	it("cair muitas vezes para de tentar, para não piorar", () => {
		const r = lerDesconexao({
			codigo: 500,
			mensagem: "socket hangup",
			seguidas: DESCONEXOES_ATE_SUSPEITAR,
		});
		expect(r.banimento === false && r.reconectar).toBe(false);
	});
});
