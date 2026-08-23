import { describe, expect, it } from "vitest";
import {
	ChaveDoCofreAusenteError,
	cifrar,
	decifrar,
	redigir,
	TextoCifradoInvalidoError,
} from "../crypto/cofre";
import { instanteLocal } from "./booking";
import {
	type EstadoParaSincronizar,
	planejarSincronizacao,
	REGRA_DE_CONFLITO,
	resolverConflito,
	resumoVazio,
	type StatusDoAtendimento,
	tituloDoEspelho,
} from "./sync";

const ONTEM = instanteLocal("2026-08-20", "10:00");
const HOJE = instanteLocal("2026-08-21", "10:00");

const estado = (over: Partial<EstadoParaSincronizar> = {}): EstadoParaSincronizar => ({
	status: "scheduled",
	startsAt: instanteLocal("2026-09-01", "14:00"),
	endsAt: instanteLocal("2026-09-01", "15:00"),
	externalEventId: null,
	externalSyncedAt: null,
	updatedAt: HOJE,
	...over,
});

const conectado = { calendarioConectado: true };

describe("cada mudança produz exatamente uma operação", () => {
	it("atendimento novo: um create", () => {
		expect(planejarSincronizacao(estado(), conectado)).toEqual({ acao: "criar" });
	});

	it("atendimento movido: um update, não um delete mais um create", () => {
		/**
		 * Apagar e recriar mudaria o id do evento no Google, perderia a
		 * confirmação de presença de quem já tinha respondido, e dispararia uma
		 * notificação de cancelamento no celular do profissional.
		 */
		const a = planejarSincronizacao(
			estado({ externalEventId: "evt-1", externalSyncedAt: ONTEM, updatedAt: HOJE }),
			conectado,
		);
		expect(a).toEqual({ acao: "atualizar", externalEventId: "evt-1" });
	});

	it("atendimento cancelado: um delete", () => {
		expect(
			planejarSincronizacao(
				estado({ status: "cancelled", externalEventId: "evt-1", externalSyncedAt: ONTEM }),
				conectado,
			),
		).toEqual({ acao: "remover", externalEventId: "evt-1" });
	});

	it("remarcado também some do calendário: o horário voltou a existir", () => {
		expect(
			planejarSincronizacao(estado({ status: "rescheduled", externalEventId: "evt-1" }), conectado)
				.acao,
		).toBe("remover");
	});
});

describe("rodar de novo não cria duplicata", () => {
	it("nada mudou desde o último espelhamento: nenhuma operação", () => {
		const a = planejarSincronizacao(
			estado({ externalEventId: "evt-1", externalSyncedAt: HOJE, updatedAt: ONTEM }),
			conectado,
		);
		expect(a).toEqual({ acao: "nada", motivo: "ja_em_dia" });
	});

	it("já espelhado nunca vira `criar`, qualquer que seja o estado", () => {
		// É a garantia contra o segundo evento: com id, o caminho é update.
		for (const status of [
			"scheduled",
			"confirmed",
			"attended",
			"no_show",
		] as StatusDoAtendimento[]) {
			const a = planejarSincronizacao(
				estado({ status, externalEventId: "evt-1", externalSyncedAt: ONTEM }),
				conectado,
			);
			expect(a.acao).not.toBe("criar");
		}
	});

	it("três execuções seguidas sem mudança: uma criação e dois no-op", () => {
		let e = estado();
		const acoes: string[] = [];

		for (let i = 0; i < 3; i++) {
			const a = planejarSincronizacao(e, conectado);
			acoes.push(a.acao);
			// Simula o efeito de cada ação no estado gravado.
			if (a.acao === "criar") e = { ...e, externalEventId: "evt-1", externalSyncedAt: e.updatedAt };
			if (a.acao === "atualizar") e = { ...e, externalSyncedAt: e.updatedAt };
		}
		expect(acoes).toEqual(["criar", "nada", "nada"]);
	});

	it("cancelado que nunca foi espelhado não vira delete de nada", () => {
		expect(
			planejarSincronizacao(estado({ status: "cancelled", externalEventId: null }), conectado),
		).toEqual({ acao: "nada", motivo: "cancelado_e_nunca_espelhado" });
	});
});

describe("calendário desconectado", () => {
	it("não enfileira pendência", () => {
		/**
		 * Desligar o calendário é um direito da pessoa. Empilhar trabalho
		 * pendente produziria uma avalanche no dia em que ela reconectar.
		 */
		const a = planejarSincronizacao(estado(), { calendarioConectado: false });
		expect(a).toEqual({ acao: "nada", motivo: "calendario_desconectado" });
	});

	it("nem para cancelar", () => {
		expect(
			planejarSincronizacao(estado({ status: "cancelled", externalEventId: "evt-1" }), {
				calendarioConectado: false,
			}).acao,
		).toBe("nada");
	});
});

describe("o título que vai para fora", () => {
	it("leva o primeiro nome e a marca, nunca o procedimento", () => {
		/**
		 * O calendário do profissional sincroniza com o celular, aparece em
		 * notificação e às vezes é compartilhado. O que a clínica sabe sobre o
		 * tratamento de alguém não atravessa essa fronteira.
		 */
		expect(tituloDoEspelho("Maria Souza Ferreira")).toBe("Pelevia · Maria");
	});

	it("nome vazio não vira título quebrado", () => {
		expect(tituloDoEspelho("   ")).toBe("Pelevia · Atendimento");
	});
});

describe("resumo por ação", () => {
	it("começa zerado e conta cada tipo separado", () => {
		// O critério é sobre **quantas** operações cada mudança produz; um total
		// agregado não responde isso.
		expect(resumoVazio()).toEqual({
			criados: 0,
			atualizados: 0,
			removidos: 0,
			semMudanca: 0,
			falhas: [],
		});
	});
});

describe("cofre de credencial", () => {
	const CHAVE = "chave-mestra-de-teste-com-mais-de-32-caracteres";
	const TOKEN = "1//0gRefreshTokenDoGoogleQueValeMuito";

	it("ida e volta", () => {
		expect(decifrar(cifrar(TOKEN, CHAVE), CHAVE)).toBe(TOKEN);
	});

	it("duas cifragens do mesmo texto são diferentes", () => {
		// Nonce por operação: sem isso, dois profissionais com o mesmo token
		// teriam o mesmo texto cifrado, e isso já é informação.
		expect(cifrar(TOKEN, CHAVE)).not.toBe(cifrar(TOKEN, CHAVE));
	});

	it("o texto cifrado não contém o segredo", () => {
		expect(cifrar(TOKEN, CHAVE)).not.toContain("RefreshToken");
	});

	it("chave errada não decifra", () => {
		const c = cifrar(TOKEN, CHAVE);
		expect(() => decifrar(c, "outra-chave-mestra-com-mais-de-32-caract")).toThrow(
			TextoCifradoInvalidoError,
		);
	});

	it("texto adulterado falha em vez de devolver lixo", () => {
		// GCM autentica: é a diferença entre falhar e mandar um token corrompido
		// para o Google.
		const c = cifrar(TOKEN, CHAVE);
		const partes = c.split(".");
		const corrompido = [partes[0], partes[1], partes[2], `${partes[3]}AA`].join(".");
		expect(() => decifrar(corrompido, CHAVE)).toThrow(/adulterado|base64/);
	});

	it.each([
		["", "vazio"],
		["v1.a.b", "partes de menos"],
		["v2.a.b.c", "versão desconhecida"],
		["v1...", "campos vazios"],
	])("formato inválido (%s) é recusado", (c) => {
		expect(() => decifrar(c, CHAVE)).toThrow(TextoCifradoInvalidoError);
	});

	it("chave-mestra curta é recusada na cifragem, não só na leitura", () => {
		expect(() => cifrar(TOKEN, "curta")).toThrow(ChaveDoCofreAusenteError);
	});

	it("a versão no prefixo permite trocar de algoritmo depois", () => {
		expect(cifrar(TOKEN, CHAVE).startsWith("v1.")).toBe(true);
	});

	it("redigir corta o segredo antes de ele chegar ao log", () => {
		// A tentação ao depurar sincronização é imprimir a credencial inteira, e
		// o log vai para observabilidade de terceiro.
		const r = redigir(TOKEN);
		expect(r).not.toContain("RefreshToken");
		expect(r).toMatch(/^1\/\/0…\d+ chars$/);
		expect(redigir(null)).toBe("(vazio)");
	});
});

describe("conflito: o Pelevia vence, sempre", () => {
	const base = {
		appointmentId: "a1",
		externalEventId: "evt-1",
		nosso: {
			startsAt: instanteLocal("2026-09-01", "14:00"),
			endsAt: instanteLocal("2026-09-01", "15:00"),
		},
		deles: {
			startsAt: instanteLocal("2026-09-01", "16:00"),
			endsAt: instanteLocal("2026-09-01", "17:00"),
		},
		quando: HOJE,
	};

	it("editado nos dois lados: o nosso horário sobrescreve", () => {
		/**
		 * A agenda do Pelevia tem cliente, serviço, duração e regra de conflito.
		 * O evento no Google é espelho. Deixar o espelho vencer faria um horário
		 * mudar sem cliente nenhuma ser avisada.
		 */
		const r = resolverConflito(base);
		expect(r.vencedor).toBe("pelevia");
		expect(r.sobrescreveu).toBe(true);
	});

	it("a sobrescrita é registrada com os dois horários", () => {
		// Quem editou no Google vai estranhar a mudança voltar, e a resposta
		// tem que existir antes da pergunta.
		const r = resolverConflito(base);
		expect(r.registro).toContain("16:00");
		expect(r.registro).toContain("14:00");
		expect(r.registro).toMatch(/altere pelo Pelevia/);
	});

	it("sem divergência, não registra sobrescrita", () => {
		expect(resolverConflito({ ...base, deles: base.nosso }).sobrescreveu).toBe(false);
	});

	it("a regra existe como texto para a tela, não só em código", () => {
		// Regra que só vive no código é regra que o usuário descobre sendo
		// surpreendido por ela.
		expect(REGRA_DE_CONFLITO).toMatch(/volta ao horário marcado aqui/);
		expect(REGRA_DE_CONFLITO).toMatch(/avisa a cliente/);
	});
});
