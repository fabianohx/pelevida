import { describe, expect, it } from "vitest";
import {
	type Autonomia,
	avaliarAntesDeCompor,
	avaliarMensagem,
	type CodigoDaRegra,
	type ContextoDaMensagem,
	HORAS_ENTRE_MENSAGENS,
	horaLocal,
	MAX_CHARS,
	QUANTIDADE_DE_REGRAS,
	quandoSai,
	SEGUNDOS_PARA_DESFAZER,
	SEM_TEXTO,
	SEMPRE_MANUAL,
	SILENCIO_TERMINA,
} from "./guarda-corpo";

/** 14h em São Paulo. */
const MEIO_DIA = new Date("2026-09-01T17:00:00Z");

const ctx = (over: Partial<ContextoDaMensagem> = {}): ContextoDaMensagem => ({
	especie: "lapsed",
	corpo: "Oi Ana, faz um tempo que você não aparece. Quer que eu reserve um horário?",
	autonomia: "approve",
	quando: MEIO_DIA,
	fusoDaClinica: "America/Sao_Paulo",
	optedOut: false,
	consentiuContato: true,
	horasDesdeAUltima: null,
	temImagemAnexada: false,
	...over,
});

function regra(c: ContextoDaMensagem, codigo: CodigoDaRegra) {
	return avaliarMensagem(c).regras.find((r) => r.regra === codigo);
}

describe("cada regra, sozinha", () => {
	it("mensagem normal passa por todas", () => {
		const v = avaliarMensagem(ctx());
		expect(v.veredicto).toBe("pass");
		expect(v.problemas).toEqual([]);
	});

	it("opt-out bloqueia mesmo com tudo o mais em ordem", () => {
		/** É a única regra que nenhuma outra compensa. */
		const v = avaliarMensagem(ctx({ optedOut: true }));
		expect(v.veredicto).toBe("block");
		expect(regra(ctx({ optedOut: true }), "opted_out")?.veredicto).toBe("block");
	});

	it("sem consentimento bloqueia", () => {
		expect(avaliarMensagem(ctx({ consentiuContato: false })).veredicto).toBe("block");
	});

	it("corpo vazio bloqueia", () => {
		expect(regra(ctx({ corpo: "   " }), "empty_body")?.veredicto).toBe("block");
	});

	it("promessa de resultado bloqueia", () => {
		for (const t of [
			"Garantimos o resultado.",
			"Resultado garantido em 30 dias.",
			"100% de eficácia.",
			"Você vai ficar perfeita.",
			"Elimina de vez as manchas.",
			"Nunca mais vai precisar.",
		]) {
			expect(regra(ctx({ corpo: t }), "no_promised_result")?.veredicto).toBe("block");
		}
	});

	it("a regra da promessa é abrangente demais de propósito", () => {
		/**
		 * Bloqueio falso custa uma mensagem adiada; passagem falsa custa uma
		 * representação no conselho. A assimetria justifica pegar demais.
		 */
		expect(
			regra(ctx({ corpo: "Te asseguro que vamos cuidar bem de você." }), "no_promised_result")
				?.veredicto,
		).toBe("block");
	});

	it("texto clínico honesto passa", () => {
		const t = "Podem ocorrer edema e hematoma nos primeiros dias. Quer marcar a avaliação?";
		expect(regra(ctx({ corpo: t }), "no_promised_result")?.veredicto).toBe("pass");
	});

	it("preço bloqueia", () => {
		for (const t of ["Só R$ 199 hoje", "por apenas 3 reais", "desconto de 40 no pacote"]) {
			expect(regra(ctx({ corpo: t }), "no_price_claim")?.veredicto).toBe("block");
		}
	});

	it("dado pessoal no corpo bloqueia", () => {
		expect(
			regra(ctx({ corpo: "Confirma o CPF 123.456.789-00?" }), "no_personal_data")?.veredicto,
		).toBe("block");
	});

	it("tratamento sensível no corpo bloqueia", () => {
		expect(
			regra(ctx({ corpo: "Sua semaglutida está acabando?" }), "sensitive_topic")?.veredicto,
		).toBe("block");
	});

	it("mensagem longa demais bloqueia", () => {
		expect(regra(ctx({ corpo: "a".repeat(MAX_CHARS + 1) }), "too_long")?.veredicto).toBe("block");
	});

	it("mensagem recente demais bloqueia", () => {
		/** Duas em menos de um dia é insistência, não lembrete. */
		expect(
			regra(ctx({ horasDesdeAUltima: HORAS_ENTRE_MENSAGENS - 1 }), "duplicate_recent")?.veredicto,
		).toBe("block");
		expect(
			regra(ctx({ horasDesdeAUltima: HORAS_ENTRE_MENSAGENS }), "duplicate_recent")?.veredicto,
		).toBe("pass");
	});

	it("foto de antes e depois em promoção bloqueia", () => {
		expect(
			regra(ctx({ temImagemAnexada: true, especie: "lapsed" }), "no_before_after_commercial")
				?.veredicto,
		).toBe("block");
	});

	it("foto no acompanhamento pós-procedimento é permitida", () => {
		expect(
			regra(
				ctx({ temImagemAnexada: true, especie: "post_procedure" }),
				"no_before_after_commercial",
			)?.veredicto,
		).toBe("pass");
	});
});

describe("horário de silêncio", () => {
	/** 21:01 em São Paulo é 00:01Z do dia seguinte. */
	const vinteEUmaEUm = new Date("2026-09-02T00:01:00Z");

	it("21:01 adia", () => {
		const v = avaliarMensagem(ctx({ quando: vinteEUmaEUm }));
		expect(v.veredicto).toBe("defer");
	});

	it("20:59 ainda passa", () => {
		const v = avaliarMensagem(ctx({ quando: new Date("2026-09-01T23:59:00Z") }));
		expect(v.veredicto).toBe("pass");
	});

	it("7h ainda é cedo; 8h já vale", () => {
		expect(avaliarMensagem(ctx({ quando: new Date("2026-09-01T10:00:00Z") })).veredicto).toBe(
			"defer",
		);
		expect(avaliarMensagem(ctx({ quando: new Date("2026-09-01T11:00:00Z") })).veredicto).toBe(
			"pass",
		);
	});

	it("adia, não bloqueia: a mensagem é boa, o horário é que não", () => {
		expect(avaliarMensagem(ctx({ quando: vinteEUmaEUm })).veredicto).not.toBe("block");
	});

	it("a hora vem do fuso, não de deslocamento fixo", () => {
		/**
		 * O Brasil já teve horário de verão e pode ter de novo. Um `-3` cravado
		 * erra três semanas por ano sem avisar.
		 */
		const instante = new Date("2026-01-15T23:30:00Z");
		expect(horaLocal(instante, "America/Sao_Paulo")).toBe(20);
		expect(horaLocal(instante, "America/Manaus")).toBe(19);
	});
});

describe("dinheiro precisa de gente", () => {
	it("crédito parado com autonomia automática vira Radar", () => {
		/** A mensagem é boa; o que não pode é sair sozinha. */
		const v = avaliarMensagem(ctx({ especie: "idle_credit", autonomia: "auto" }));
		expect(v.veredicto).toBe("reroute");
		expect(v.motivo).toMatch(/não sai sozinha/);
	});

	it("plano vencendo com automática também", () => {
		expect(avaliarMensagem(ctx({ especie: "plan_expiring", autonomia: "auto" })).veredicto).toBe(
			"reroute",
		);
	});

	it("com aprovação humana, passa normalmente", () => {
		for (const a of ["manual", "approve"] as Autonomia[]) {
			expect(avaliarMensagem(ctx({ especie: "idle_credit", autonomia: a })).veredicto).toBe("pass");
		}
	});

	it("espécie que não é dinheiro sai sozinha", () => {
		expect(avaliarMensagem(ctx({ especie: "lapsed", autonomia: "auto" })).veredicto).toBe("pass");
	});

	it("a lista de sempre-manual não está vazia", () => {
		expect(SEMPRE_MANUAL.length).toBeGreaterThan(0);
	});
});

describe("o veredicto e a auditoria", () => {
	it("toda regra é registrada, passe ou não", () => {
		/** Um log que para no primeiro erro esconde os outros três. */
		const v = avaliarMensagem(ctx({ optedOut: true, corpo: "Garantido!" }));
		expect(v.regras).toHaveLength(QUANTIDADE_DE_REGRAS);
		expect(v.problemas.length).toBeGreaterThan(1);
	});

	it("são catorze regras", () => {
		/** Regra nova entra com teste, ou este número denuncia. */
		expect(QUANTIDADE_DE_REGRAS).toBe(14);
	});

	it("bloqueio ganha de redirecionamento, que ganha de adiamento", () => {
		const v = avaliarMensagem(
			ctx({
				especie: "idle_credit",
				autonomia: "auto",
				quando: new Date("2026-09-02T00:30:00Z"),
				corpo: "Garantimos o resultado.",
			}),
		);
		expect(v.veredicto).toBe("block");
	});

	it("redirecionamento ganha de adiamento", () => {
		const v = avaliarMensagem(
			ctx({
				especie: "idle_credit",
				autonomia: "auto",
				quando: new Date("2026-09-02T00:30:00Z"),
			}),
		);
		expect(v.veredicto).toBe("reroute");
	});

	it("o motivo é para a clínica ler, sem jargão", () => {
		const v = avaliarMensagem(ctx({ corpo: "100% garantido" }));
		expect(v.motivo).not.toMatch(/regex|regra \d|null|undefined/i);
	});
});

describe("não existe bypass", () => {
	it("o contexto não tem campo para pular o guarda-corpo", () => {
		/**
		 * Não é que seja difícil de usar: é que não existe, e por isso não pode
		 * ser passado por engano numa refatoração às onze da noite.
		 */
		const campos = Object.keys(ctx());
		for (const proibido of ["bypass", "skip", "force", "ignorar", "semGuardaCorpo"]) {
			expect(campos).not.toContain(proibido);
		}
	});

	it("autonomia automática não pula regra nenhuma", () => {
		const v = avaliarMensagem(ctx({ autonomia: "auto", optedOut: true }));
		expect(v.veredicto).toBe("block");
	});
});

describe("o que dá para barrar antes de escrever a mensagem", () => {
	/**
	 * Compor é a única etapa cara da noite. Na primeira varredura de verdade,
	 * 324 mensagens foram escritas e 324 bloqueadas por falta de consentimento —
	 * cinco minutos e dinheiro real para produzir nada.
	 */
	const semCorpo = (over: Partial<ContextoDaMensagem> = {}) => {
		const { corpo: _corpo, ...resto } = ctx(over);
		return resto;
	};

	/**
	 * O conjunto é a decisão, e é onde o erro entraria: pôr aqui uma regra que
	 * olha o texto faria o pré-filtro julgar a mensagem vazia que ainda não
	 * existe — e bloquear a noite inteira por `empty_body`.
	 */
	it("só entram no pré-filtro regras que não olham o texto", () => {
		expect([...SEM_TEXTO].sort()).toEqual([
			"duplicate_recent",
			"no_before_after_commercial",
			"no_consent",
			"opted_out",
			"quiet_hours",
		]);
	});

	/**
	 * `money_needs_human` é do mesmo tipo — não olha o texto — e fica fora de
	 * propósito: ela redireciona, e o card do Radar precisa da mensagem escrita.
	 */
	it("a regra que redireciona fica fora", () => {
		expect(SEM_TEXTO.has("money_needs_human")).toBe(false);
	});

	it("sem consentimento, barra antes", () => {
		const v = avaliarAntesDeCompor(semCorpo({ consentiuContato: false }));

		expect(v?.veredicto).toBe("block");
		expect(v?.motivo).toMatch(/consentimento/i);
	});

	it("quem pediu para sair, barra antes", () => {
		expect(avaliarAntesDeCompor(semCorpo({ optedOut: true }))?.veredicto).toBe("block");
	});

	it("madrugada adia antes, em vez de escrever para guardar", () => {
		const v = avaliarAntesDeCompor(semCorpo({ quando: new Date("2026-09-01T06:00:00Z") }));
		expect(v?.veredicto).toBe("defer");
	});

	/**
	 * O caminho normal devolve `null`: nada a dizer sem o texto. É o que garante
	 * que o pré-filtro não decide nada sozinho.
	 */
	it("cliente em ordem passa e a mensagem é escrita", () => {
		expect(avaliarAntesDeCompor(semCorpo())).toBeNull();
	});

	/**
	 * **A regra 4.** O pré-filtro não pode liberar: `reroute` de dinheiro tem que
	 * seguir para a composição, porque o card do Radar precisa do texto.
	 */
	it("dinheiro no automático não é decidido antes — a mensagem ainda é escrita", () => {
		const v = avaliarAntesDeCompor(
			semCorpo({ especie: "idle_credit", autonomia: "auto", consentiuContato: true }),
		);
		expect(v).toBeNull();
	});

	/**
	 * O veredicto lista só o que rodou. Dizer que `no_promised_result` passou
	 * sem haver texto seria uma auditoria mentindo sobre si mesma.
	 */
	it("a auditoria não alega ter rodado regra de texto", () => {
		const v = avaliarAntesDeCompor(semCorpo({ consentiuContato: false }));
		const codigos = (v?.regras ?? []).map((r) => r.regra);

		expect(codigos).toContain("no_consent");
		expect(codigos).not.toContain("no_promised_result");
		expect(codigos).not.toContain("empty_body");
	});
});

describe("quando a mensagem sai", () => {
	/**
	 * O guarda-corpo julga o horário na varredura, às três da manhã. A aprovação
	 * acontece quando a recepcionista abre a tela — que pode ser onze da noite.
	 * Sem esta conta, o silêncio que a varredura respeitou seria furado pelo
	 * clique.
	 */
	const SP = "America/Sao_Paulo";

	it("de dia, sai depois da janela de arrependimento", () => {
		/** 14h em São Paulo. */
		const p = quandoSai(new Date("2026-09-01T17:00:00Z"), SP);

		expect(p.adiada).toBe(false);
		expect(p.quando.getTime() - Date.parse("2026-09-01T17:00:00Z")).toBe(
			SEGUNDOS_PARA_DESFAZER * 1000,
		);
	});

	/**
	 * Hora quebrada de propósito: com 23h em ponto, somar horas inteiras já cai
	 * em minuto zero por acidente, e o teste passa sem a linha que zera. Foi o
	 * que aconteceu na primeira versão deste arquivo.
	 */
	it("à noite, empurra para as oito em ponto do dia seguinte", () => {
		/** 23h17m40s em São Paulo. */
		const p = quandoSai(new Date("2026-09-01T02:17:40Z"), SP);

		expect(p.adiada).toBe(true);
		expect(horaLocal(p.quando, SP)).toBe(SILENCIO_TERMINA);
		/** Em ponto: sai às 8h, não às 8h18m10s. */
		expect(p.quando.toISOString()).toMatch(/T11:00:00\.000Z$/);
	});

	it("de madrugada, sai às oito do mesmo dia", () => {
		/** 5h em São Paulo. */
		const p = quandoSai(new Date("2026-09-01T08:00:00Z"), SP);

		expect(p.adiada).toBe(true);
		expect(horaLocal(p.quando, SP)).toBe(SILENCIO_TERMINA);
		/** Menos de um dia à frente: é hoje de manhã, não amanhã. */
		expect(p.quando.getTime() - Date.parse("2026-09-01T08:00:00Z")).toBeLessThan(86_400_000);
	});

	/**
	 * A janela de trinta segundos entra **antes** da checagem de horário. Sem
	 * isso, aprovar às 20h59m45s daria uma partida às 21h00m15s — dentro do
	 * silêncio, pela porta dos fundos.
	 */
	it("os trinta segundos podem empurrar para dentro do silêncio, e aí adia", () => {
		/** 20h59m45s em São Paulo. */
		const p = quandoSai(new Date("2026-09-01T23:59:45Z"), SP);
		expect(p.adiada).toBe(true);
	});

	it("o fuso é o da clínica, não o do servidor", () => {
		/** 23h em São Paulo é 21h em Fernando de Noronha — silêncio nos dois. */
		const meioDiaEmManaus = new Date("2026-09-01T16:00:00Z");
		expect(quandoSai(meioDiaEmManaus, "America/Manaus").adiada).toBe(false);
		expect(quandoSai(meioDiaEmManaus, "Pacific/Auckland").adiada).toBe(true);
	});
});
