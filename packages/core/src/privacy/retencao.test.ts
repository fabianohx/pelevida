import { describe, expect, it } from "vitest";
import {
	ANOS_RETENCAO_PRONTUARIO,
	decidirExclusao,
	protocoloDePedido,
	valoresAnonimizados,
} from "./retencao";

const AGORA = new Date("2026-08-21T12:00:00Z");

describe("pedido de exclusão", () => {
	it("sem atendimento, apaga tudo", () => {
		const d = decidirExclusao({ temRegistroClinico: false, ultimoAtendimentoEm: null }, AGORA);
		expect(d.acao).toBe("apagar");
		expect(d.explicacao).toMatch(/apagado por completo/);
	});

	it("com atendimento recente, anonimiza e mantém o prontuário", () => {
		// Apagar tudo descumpre a guarda do conselho; não apagar nada descumpre
		// a LGPD. Anonimizar o identificador resolve os dois.
		const d = decidirExclusao(
			{ temRegistroClinico: true, ultimoAtendimentoEm: new Date("2025-03-10") },
			AGORA,
		);
		expect(d.acao).toBe("anonimizar");
		if (d.acao !== "anonimizar") return;
		expect(d.retencaoAte.getFullYear()).toBe(2045);
		expect(d.explicacao).toMatch(/continua guardado, sem dono/);
		expect(d.explicacao).toMatch(/2045/);
	});

	it("com atendimento de mais de 20 anos, a guarda venceu e apaga", () => {
		const d = decidirExclusao(
			{ temRegistroClinico: true, ultimoAtendimentoEm: new Date("2005-01-01") },
			AGORA,
		);
		expect(d.acao).toBe("apagar");
		expect(d.explicacao).toMatch(new RegExp(`${ANOS_RETENCAO_PRONTUARIO} anos`));
	});

	it("na virada exata de 20 anos, já pode apagar", () => {
		const d = decidirExclusao(
			{ temRegistroClinico: true, ultimoAtendimentoEm: new Date("2006-08-21T12:00:00Z") },
			AGORA,
		);
		expect(d.acao).toBe("apagar");
	});

	it("um dia antes da virada, ainda anonimiza", () => {
		const d = decidirExclusao(
			{ temRegistroClinico: true, ultimoAtendimentoEm: new Date("2006-08-22T12:00:00Z") },
			AGORA,
		);
		expect(d.acao).toBe("anonimizar");
	});

	it("prontuário sem data de atendimento conta a partir de hoje", () => {
		// Conservador de propósito: sem saber quando foi, a guarda começa agora.
		const d = decidirExclusao({ temRegistroClinico: true, ultimoAtendimentoEm: null }, AGORA);
		expect(d.acao).toBe("anonimizar");
		if (d.acao === "anonimizar") expect(d.retencaoAte.getFullYear()).toBe(2046);
	});

	it("a explicação é para a clínica ler, não para o log", () => {
		const d = decidirExclusao(
			{ temRegistroClinico: true, ultimoAtendimentoEm: new Date("2025-03-10") },
			AGORA,
		);
		// Sem nome de tabela, sem nome de coluna, sem sigla de sistema.
		expect(d.explicacao).not.toMatch(/clients|audit_log|null|uuid|schema/i);
	});
});

describe("anonimização", () => {
	it("o nome diz o que aconteceu, em vez de ficar vazio", () => {
		// Linha sem nome, daqui a três anos, é tratada como erro de importação.
		const v = valoresAnonimizados("20260821-AB12CD");
		expect(v.name).toMatch(/anonimizada/);
		expect(v.name).toContain("20260821-AB12CD");
	});

	it("apaga as colunas por onde a reidentificação passaria", () => {
		const v = valoresAnonimizados("X");
		expect(v.phone_e164).toBeNull();
		expect(v.cpf).toBeNull();
		expect(v.birth_date).toBeNull();
	});

	it("tira o consentimento junto", () => {
		// Senão o motor continuaria achando que pode mandar mensagem.
		expect(valoresAnonimizados("X").consent_contact).toBe(false);
	});
});

describe("protocolo", () => {
	it("é curto e citável", () => {
		expect(protocoloDePedido(AGORA, "abc123def")).toBe("20260821-ABC123");
	});
});
