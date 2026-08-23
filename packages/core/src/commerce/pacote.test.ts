import { describe, expect, it } from "vitest";
import {
	escolherPacote,
	fraseDoSaldo,
	MIN_DIAS_SEM_COMPRAR,
	MIN_VALOR_PARADA_CENTS,
	type PerfilDeConsumo,
	pararamDeComprar,
	queimandoPacoteSemComprar,
	type SaldoDePacote,
	venceu,
} from "./pacote";

const HOJE = new Date("2026-09-01T14:00:00Z");

const saldo = (over: Partial<SaldoDePacote> & { id: string }): SaldoDePacote => ({
	clientId: "cli-1",
	serviceId: "radio",
	sessionsTotal: 10,
	sessionsUsed: 0,
	sessionsLeft: 10,
	expiresAt: null,
	compradoEm: new Date("2026-01-01T00:00:00Z"),
	...over,
});

describe("qual pacote gastar", () => {
	it("o que vence primeiro", () => {
		/**
		 * Gastar o sem validade enquanto outro caminha para o vencimento é como
		 * a cliente perde sessão que pagou.
		 */
		const escolha = escolherPacote(
			[saldo({ id: "sem-validade" }), saldo({ id: "vence", expiresAt: new Date("2026-10-01") })],
			"radio",
			HOJE,
		);
		expect(escolha.usa && escolha.pacote.id).toBe("vence");
	});

	it("entre dois que vencem no mesmo dia, o mais antigo", () => {
		const dia = new Date("2026-10-01");
		const escolha = escolherPacote(
			[
				saldo({ id: "novo", expiresAt: dia, compradoEm: new Date("2026-06-01") }),
				saldo({ id: "velho", expiresAt: dia, compradoEm: new Date("2026-02-01") }),
			],
			"radio",
			HOJE,
		);
		expect(escolha.usa && escolha.pacote.id).toBe("velho");
	});

	it("empate total: fecha o de menor saldo", () => {
		/** Melhor zerar um pacote que deixar três abertos com uma sessão cada. */
		const escolha = escolherPacote(
			[saldo({ id: "cheio", sessionsLeft: 8 }), saldo({ id: "quase", sessionsLeft: 1 })],
			"radio",
			HOJE,
		);
		expect(escolha.usa && escolha.pacote.id).toBe("quase");
	});

	it("pacote de outro serviço não é usado", () => {
		const escolha = escolherPacote([saldo({ id: "p", serviceId: "peeling" })], "radio", HOJE);
		expect(escolha.usa).toBe(false);
		if (escolha.usa) return;
		expect(escolha.motivo).toBe("sem_pacote");
	});

	it("pacote zerado não é usado, e a frase diz por quê", () => {
		const escolha = escolherPacote([saldo({ id: "p", sessionsLeft: 0 })], "radio", HOJE);
		expect(escolha.usa).toBe(false);
		if (escolha.usa) return;
		expect(escolha.motivo).toBe("todos_zerados");
		expect(escolha.mensagem).toMatch(/já foi todo usado/);
	});

	it("pacote vencido não é usado", () => {
		const escolha = escolherPacote(
			[saldo({ id: "p", expiresAt: new Date("2026-08-01") })],
			"radio",
			HOJE,
		);
		expect(escolha.usa).toBe(false);
		if (escolha.usa) return;
		expect(escolha.motivo).toBe("todos_vencidos");
	});

	it("vencido é ignorado, mas um válido ao lado é usado", () => {
		const escolha = escolherPacote(
			[
				saldo({ id: "vencido", expiresAt: new Date("2026-08-01") }),
				saldo({ id: "vale", expiresAt: new Date("2026-12-01") }),
			],
			"radio",
			HOJE,
		);
		expect(escolha.usa && escolha.pacote.id).toBe("vale");
	});

	it("sem pacote nenhum", () => {
		const escolha = escolherPacote([], "radio", HOJE);
		expect(escolha.usa).toBe(false);
	});
});

describe("quando o pacote vence", () => {
	it("o que vence hoje ainda vale hoje", () => {
		/** Vencer no meio do expediente tira sessão de quem está na maca. */
		expect(venceu(saldo({ id: "p", expiresAt: new Date("2026-09-01") }), HOJE)).toBe(false);
	});

	it("ontem já venceu", () => {
		expect(venceu(saldo({ id: "p", expiresAt: new Date("2026-08-31") }), HOJE)).toBe(true);
	});

	it("sem validade nunca vence", () => {
		expect(venceu(saldo({ id: "p" }), HOJE)).toBe(false);
	});
});

describe("a frase do saldo", () => {
	it("mostra a conta", () => {
		expect(fraseDoSaldo(saldo({ id: "p", sessionsLeft: 3 }))).toBe("3 de 10 sessões");
	});

	it("com validade, diz quando vence", () => {
		expect(fraseDoSaldo(saldo({ id: "p", expiresAt: new Date("2026-12-31") }))).toMatch(
			/vence em 31\/12\/2026/,
		);
	});

	it("uma sessão é singular", () => {
		expect(fraseDoSaldo(saldo({ id: "p", sessionsTotal: 1, sessionsLeft: 1 }))).toBe(
			"1 de 1 sessão",
		);
	});
});

describe("o sinal de quem parou de comprar", () => {
	const perfil = (over: Partial<PerfilDeConsumo> = {}): PerfilDeConsumo => ({
		clientId: "cli-1",
		valor12mCents: 800_000,
		diasSemComprar: 90,
		cicloDeCompraDias: 30,
		sessoesRecentes: 0,
		...over,
	});

	it("gastou bem, comprava a cada 30 dias, sumiu há 90", () => {
		expect(pararamDeComprar([perfil()])[0]?.parou).toBe(true);
	});

	it("quem gastou pouco não entra", () => {
		expect(
			pararamDeComprar([perfil({ valor12mCents: MIN_VALOR_PARADA_CENTS - 1 })])[0]?.parou,
		).toBe(false);
	});

	it("sem ritmo de compra não dá para dizer que parou", () => {
		/** Menos de três compras não é um ritmo, é coincidência. */
		expect(pararamDeComprar([perfil({ cicloDeCompraDias: null })])[0]?.parou).toBe(false);
	});

	it("um ciclo de atraso ainda não é parada", () => {
		expect(pararamDeComprar([perfil({ diasSemComprar: 40 })])[0]?.parou).toBe(false);
	});

	it("ciclo curto não dispara antes do piso de dias", () => {
		/**
		 * Quem compra a cada 10 dias estaria "parada" com 20 dias sem comprar,
		 * e 20 dias é férias. O piso de 45 existe por isso.
		 */
		const p = perfil({ cicloDeCompraDias: 10, diasSemComprar: MIN_DIAS_SEM_COMPRAR - 1 });
		expect(pararamDeComprar([p])[0]?.parou).toBe(false);
	});

	it("a explicação mostra a conta, não só o veredicto", () => {
		const s = pararamDeComprar([perfil()])[0];
		expect(s?.explicacao).toMatch(/90 dias sem comprar/);
		expect(s?.explicacao).toMatch(/a cada 30 dias/);
	});
});

describe("queimando pacote sem comprar", () => {
	const base: PerfilDeConsumo = {
		clientId: "cli-1",
		valor12mCents: 800_000,
		diasSemComprar: 90,
		cicloDeCompraDias: 30,
		sessoesRecentes: 0,
	};

	it("é o caso do critério: parou de comprar e continua vindo", () => {
		/**
		 * O sinal mais traiçoeiro do negócio: a agenda parece ótima e a receita
		 * dela parou meses atrás. Quem olha a agenda não vê nada de errado.
		 */
		const s = queimandoPacoteSemComprar([{ ...base, sessoesRecentes: 6 }]);
		expect(s).toHaveLength(1);
		expect(s[0]?.explicacao).toMatch(/Continua vindo: 6 sessões/);
	});

	it("quem parou e sumiu fica de fora", () => {
		/**
		 * Ela também parou, mas é outra conversa: reativação. Mandar "sentimos
		 * sua falta" para quem esteve aqui ontem é o erro que a separação evita.
		 */
		expect(queimandoPacoteSemComprar([{ ...base, sessoesRecentes: 0 }])).toEqual([]);
	});

	it("quem vem e continua comprando não é sinal", () => {
		expect(
			queimandoPacoteSemComprar([{ ...base, diasSemComprar: 10, sessoesRecentes: 6 }]),
		).toEqual([]);
	});

	it("uma sessão é singular na frase", () => {
		const s = queimandoPacoteSemComprar([{ ...base, sessoesRecentes: 1 }]);
		expect(s[0]?.explicacao).toMatch(/1 sessão de pacote/);
	});
});
