import { describe, expect, it } from "vitest";
import {
	aposCobranca,
	aposFalha,
	FALHAS_ATE_INADIMPLENTE,
	fraseDaInadimplencia,
	fraseDaOferta,
	type PedidoDePlano,
	validarPlano,
	virarCiclo,
} from "./plano";

const pedido = (over: Partial<PedidoDePlano> = {}): PedidoDePlano => ({
	nome: "Essencial",
	mensalidadeCents: 30000,
	creditoCents: 40000,
	validadeMeses: 12,
	creditoAcumula: true,
	tetoDeAcumuloMeses: 3,
	ativo: true,
	...over,
});

describe("o catálogo de planos", () => {
	it("crédito acima da mensalidade é o caso normal, não erro", () => {
		/**
		 * R$ 300 que viram R$ 400 é o que faz a cliente assinar. Uma validação
		 * exigindo o contrário seria o sistema recusando o produto.
		 */
		expect(validarPlano(pedido({ mensalidadeCents: 30000, creditoCents: 40000 })).ok).toBe(true);
	});

	it("crédito abaixo da mensalidade também é aceito", () => {
		/** Existe, é ruim de vender, e não é papel do sistema opinar. */
		expect(validarPlano(pedido({ creditoCents: 20000 })).ok).toBe(true);
	});

	it("crédito zero não é plano", () => {
		const r = validarPlano(pedido({ creditoCents: 0 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("credito_invalido");
	});

	it("mensalidade zero não é plano", () => {
		expect(validarPlano(pedido({ mensalidadeCents: 0 })).ok).toBe(false);
	});

	it("plano sem nome é recusado", () => {
		expect(validarPlano(pedido({ nome: "   " })).ok).toBe(false);
	});

	it("teto de acúmulo sem acúmulo é recusado", () => {
		/** Campo preenchido que não faz nada é campo que engana quem configura. */
		const r = validarPlano(pedido({ creditoAcumula: false, tetoDeAcumuloMeses: 3 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("teto_sem_acumulo");
	});

	it("sem acúmulo e sem teto está certo", () => {
		expect(validarPlano(pedido({ creditoAcumula: false, tetoDeAcumuloMeses: null })).ok).toBe(true);
	});

	it("acúmulo sem teto está certo", () => {
		expect(validarPlano(pedido({ tetoDeAcumuloMeses: null })).ok).toBe(true);
	});

	it("o nome é aparado", () => {
		const r = validarPlano(pedido({ nome: "  Essencial  " }));
		expect(r.ok && r.plano.nome).toBe("Essencial");
	});
});

describe("a frase da oferta", () => {
	it("mostra a margem em reais primeiro, percentual depois", () => {
		const f = fraseDaOferta({ mensalidadeCents: 30000, creditoCents: 40000 });
		expect(f).toMatch(/R\$\s?100,00 a mais/);
		expect(f).toMatch(/33%/);
	});

	it("sem margem, não inventa vantagem", () => {
		const f = fraseDaOferta({ mensalidadeCents: 30000, creditoCents: 30000 });
		expect(f).not.toMatch(/a mais/);
	});

	it("não promete resultado", () => {
		/** Resolução CFM 2.336/2023 vale inclusive em texto de oferta. */
		const f = fraseDaOferta({ mensalidadeCents: 30000, creditoCents: 40000 });
		expect(f).not.toMatch(/garant|resultado|transform/i);
	});
});

describe("a virada do ciclo", () => {
	const plano = { creditoCents: 40000, creditoAcumula: true, tetoDeAcumuloMeses: 3 };

	it("acumula enquanto cabe no teto", () => {
		const r = virarCiclo({ saldoAnteriorCents: 40000, plano });
		expect(r.concederCents).toBe(40000);
		expect(r.expirarCents).toBe(0);
	});

	it("o que passa do teto expira, e a frase diz quanto", () => {
		/** Teto de 3 meses = R$ 1.200. Saldo 100.000 + 40.000 = 140.000. */
		const r = virarCiclo({ saldoAnteriorCents: 100000, plano });
		expect(r.expirarCents).toBe(-20000);
		expect(r.explicacao).toMatch(/passaram do teto/);
	});

	it("exatamente no teto não expira nada", () => {
		expect(virarCiclo({ saldoAnteriorCents: 80000, plano }).expirarCents).toBe(0);
	});

	it("sem acúmulo, o saldo antigo expira inteiro", () => {
		/** É a regra que a cliente aceitou; escondê-la faz o saldo sumir sem explicação. */
		const r = virarCiclo({
			saldoAnteriorCents: 25000,
			plano: { creditoCents: 40000, creditoAcumula: false, tetoDeAcumuloMeses: null },
		});
		expect(r.expirarCents).toBe(-25000);
		expect(r.explicacao).toMatch(/não acumula/);
	});

	it("sem acúmulo e sem saldo não gera evento de expiração", () => {
		const r = virarCiclo({
			saldoAnteriorCents: 0,
			plano: { creditoCents: 40000, creditoAcumula: false, tetoDeAcumuloMeses: null },
		});
		expect(r.expirarCents).toBe(0);
	});

	it("acúmulo sem teto nunca expira", () => {
		const r = virarCiclo({
			saldoAnteriorCents: 999999,
			plano: { creditoCents: 40000, creditoAcumula: true, tetoDeAcumuloMeses: null },
		});
		expect(r.expirarCents).toBe(0);
	});

	it("o crédito do ciclo é sempre concedido, mesmo com expiração", () => {
		expect(virarCiclo({ saldoAnteriorCents: 500000, plano }).concederCents).toBe(40000);
	});
});

describe("cobrança falhando", () => {
	it("uma falha não vira inadimplência", () => {
		/**
		 * Uma é cartão sem limite num dia ruim. Marcar na primeira derrubaria o
		 * desconto no caixa de quem só precisava trocar o cartão.
		 */
		const r = aposFalha({ status: "active", falhas: 0 }, "saldo insuficiente");
		expect(r.status).toBe("active");
		expect(r.falhas).toBe(1);
	});

	it("na segunda, vira", () => {
		const r = aposFalha(
			{ status: "active", falhas: FALHAS_ATE_INADIMPLENTE - 1 },
			"cartão expirado",
		);
		expect(r.status).toBe("past_due");
	});

	it("cobrança que passa zera o contador", () => {
		expect(aposCobranca({ status: "past_due", falhas: 3 })).toEqual({
			status: "active",
			falhas: 0,
		});
	});

	it("cancelada continua cancelada, mesmo com cobrança entrando", () => {
		/** Cobrança que chega depois do cancelamento não ressuscita o plano. */
		expect(aposCobranca({ status: "cancelled", falhas: 0 }).status).toBe("cancelled");
		expect(aposFalha({ status: "cancelled", falhas: 0 }, "x").status).toBe("cancelled");
	});

	it("a frase da inadimplência diz quantas e por quê", () => {
		const f = fraseDaInadimplencia({ status: "past_due", falhas: 2 }, "cartão expirado");
		expect(f).toBe("2 tentativas sem sucesso: cartão expirado.");
	});

	it("sem inadimplência, sem frase", () => {
		expect(fraseDaInadimplencia({ status: "active", falhas: 1 }, "x")).toBe("");
	});

	it("uma tentativa é singular", () => {
		expect(fraseDaInadimplencia({ status: "past_due", falhas: 1 }, null)).toBe(
			"1 tentativa sem sucesso.",
		);
	});
});
