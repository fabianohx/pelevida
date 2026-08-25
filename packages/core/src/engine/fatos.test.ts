import { describe, expect, it } from "vitest";
import type { ClienteParaVarredura } from "./detectores";
import { evidenciaDoCard, fatosDaCliente, ultimoServicoPorCliente } from "./fatos";

/**
 * Os fatos, e o que o card mostra deles.
 *
 * O que estes testes protegem é a diferença entre "conferir a conta" e
 * "acreditar na conta": o card mostra pares porque `última visita: há 146 dias`
 * pode ser conferido, e a mesma informação dentro de uma frase não.
 */

const HOJE = "2026-08-24";

const cliente = (over: Partial<ClienteParaVarredura> = {}): ClienteParaVarredura => ({
	clientId: "c1",
	ultimaVisita: "2026-03-31",
	primeiraVisita: "2024-01-10",
	visitas: 12,
	valor12mCents: 471_880,
	aniversario: null,
	creditoCents: 0,
	sessoesParadas: 0,
	planoVenceEm: null,
	temAgendamentoFuturo: false,
	...over,
});

describe("os fatos que o motor sabe", () => {
	it("conta os dias a partir do dia civil da clínica", () => {
		const f = fatosDaCliente({ cliente: cliente(), ultimoServico: null, hoje: HOJE });
		expect(f.diasDesdeUltimaVisita).toBe("146");
	});

	/** Cliente que nunca veio não tem "há X dias" — e zero seria mentira. */
	it("quem nunca veio não ganha o fato", () => {
		const f = fatosDaCliente({
			cliente: cliente({ ultimaVisita: null }),
			ultimoServico: null,
			hoje: HOJE,
		});
		expect(f.diasDesdeUltimaVisita).toBeUndefined();
	});

	/** "Você tem saldo" basta; quanto é conversa de balcão. */
	it("crédito parado é sim, nunca o valor", () => {
		const f = fatosDaCliente({
			cliente: cliente({ creditoCents: 30_000 }),
			ultimoServico: null,
			hoje: HOJE,
		});
		expect(f.temCreditoParado).toBe("sim");
		expect(JSON.stringify(f)).not.toContain("30000");
	});
});

describe("a evidência do card", () => {
	it("vira pares com rótulo de tela", () => {
		const e = evidenciaDoCard(
			{ cliente: cliente(), ultimoServico: "Limpeza", hoje: HOJE },
			"não deveria aparecer",
		);

		expect(e["última visita"]).toBe("há 146 dias");
		expect(e.serviço).toBe("Limpeza");
		expect(e.conta).toBeUndefined();
	});

	/**
	 * O card foi desenhado para pares. Um parágrafo dentro de uma chave só
	 * renderiza, e foi o que a primeira noite de verdade produziu — oito linhas
	 * de texto antes do primeiro botão.
	 */
	it("nenhum valor é uma frase inteira", () => {
		const e = evidenciaDoCard({ cliente: cliente(), ultimoServico: null, hoje: HOJE }, "x");
		for (const v of Object.values(e)) {
			expect(v.length).toBeLessThan(40);
		}
	});

	/**
	 * O buraco na agenda é da clínica, não de uma cliente: não há fato de
	 * cadastro para mostrar, e aí a explicação em prosa é tudo que existe.
	 */
	it("sem fato nenhum, cai na explicação do motor", () => {
		const vazia = cliente({
			ultimaVisita: null,
			primeiraVisita: null,
			valor12mCents: 0,
			aniversario: null,
			planoVenceEm: null,
		});
		const e = evidenciaDoCard(
			{ cliente: vazia, ultimoServico: null, hoje: HOJE },
			"2026-09-02: 6h de 8h vagas — 75% da agenda.",
		);
		expect(e.conta).toMatch(/75%/);
	});

	/**
	 * O gasto do ano está em `FATOS_PROIBIDOS` — nenhuma mensagem o cita. Mas a
	 * dona vê o da própria cliente, e é o número que separa "manda hoje" de
	 * "manda quando sobrar tempo". A proibição é sobre o que sai da clínica.
	 */
	it("mostra o gasto do ano, que a mensagem nunca cita", () => {
		const e = evidenciaDoCard({ cliente: cliente(), ultimoServico: null, hoje: HOJE }, "x");
		/** `Intl` põe espaço não-quebrável depois do R$; comparar por dígito evita a armadilha. */
		expect(e["gasto no ano"]).toMatch(/^R\$.4\.718,80$/);

		const f = fatosDaCliente({ cliente: cliente(), ultimoServico: null, hoje: HOJE });
		expect(JSON.stringify(f)).not.toContain("4718");
	});

	it("plano vencido é dito por extenso, não como dia negativo", () => {
		const e = evidenciaDoCard(
			{ cliente: cliente({ planoVenceEm: "2026-08-01" }), ultimoServico: null, hoje: HOJE },
			"x",
		);
		expect(e["plano vence"]).toBe("vencido");
	});
});

describe("o serviço mais recente", () => {
	it("é o do dia mais novo, não o primeiro da lista", () => {
		const m = ultimoServicoPorCliente([
			{ clientId: "c1", servico: "Velho", dia: "2026-01-01", pedeAcompanhamento: false },
			{ clientId: "c1", servico: "Novo", dia: "2026-08-01", pedeAcompanhamento: false },
			{ clientId: "c1", servico: "Meio", dia: "2026-04-01", pedeAcompanhamento: false },
		]);
		expect(m.get("c1")).toBe("Novo");
	});
});
