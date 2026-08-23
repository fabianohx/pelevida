import { describe, expect, it } from "vitest";
import {
	aposEmissao,
	aposFalhaNaEmissao,
	esperaDaTentativa,
	estaNaVez,
	fraseDaNota,
	type NotaNaFila,
	referenciaDaVenda,
	TENTATIVAS_MAXIMAS,
} from "./nfse";

const AGORA = new Date("2026-09-01T18:00:00Z");

const nota = (over: Partial<NotaNaFila> = {}): NotaNaFila => ({
	id: "n1",
	saleId: "v1",
	referencia: "venda-v1",
	situacao: "pending",
	tentativas: 0,
	proximaTentativa: null,
	ultimoErro: null,
	falhaDefinitiva: false,
	...over,
});

const temporario = { mensagem: "O emissor está indisponível.", temporario: true };
const definitivo = { mensagem: "CNAE não habilitado.", temporario: false };

describe("a política de retentativa", () => {
	it("erro temporário marca a próxima tentativa", () => {
		const d = aposFalhaNaEmissao(nota(), temporario, AGORA);
		expect(d.falhaDefinitiva).toBe(false);
		expect(d.proximaTentativa).toEqual(new Date("2026-09-01T18:01:00Z"));
	});

	it("erro permanente não vira retentativa", () => {
		/**
		 * Recusa por CNAE errado não melhora insistindo, e insistir enche o log
		 * de ruído que esconde a falha temporária de verdade.
		 */
		const d = aposFalhaNaEmissao(nota(), definitivo, AGORA);
		expect(d.falhaDefinitiva).toBe(true);
		expect(d.proximaTentativa).toBeNull();
	});

	it("a espera cresce e para de crescer", () => {
		/**
		 * Exponencial sem teto coloca a sexta tentativa três dias depois, e uma
		 * nota emitida três dias atrasada é problema fiscal, não retentativa.
		 */
		const esperas = [1, 2, 3, 4, 5, 6].map(esperaDaTentativa);
		expect(esperas).toEqual([1, 5, 15, 60, 240, 240]);
	});

	it("as seis tentativas cobrem a noite", () => {
		/** A prefeitura que cai à tarde volta de manhã: é o caso comum. */
		const total = [1, 2, 3, 4, 5, 6].map(esperaDaTentativa).reduce((a, b) => a + b, 0);
		expect(total).toBeGreaterThan(9 * 60);
	});

	it("na última tentativa, desiste e diz o que fazer", () => {
		const d = aposFalhaNaEmissao(nota({ tentativas: TENTATIVAS_MAXIMAS - 1 }), temporario, AGORA);
		expect(d.falhaDefinitiva).toBe(true);
		expect(d.mensagem).toMatch(/Emita manualmente/);
	});

	it("a mensagem de espera diz quando", () => {
		expect(aposFalhaNaEmissao(nota(), temporario, AGORA).mensagem).toMatch(/em 1 minuto/);
		expect(aposFalhaNaEmissao(nota({ tentativas: 1 }), temporario, AGORA).mensagem).toMatch(
			/em 5 minutos/,
		);
	});

	it("emissão fecha a fila", () => {
		const d = aposEmissao(2);
		expect(d.situacao).toBe("issued");
		expect(d.proximaTentativa).toBeNull();
	});
});

describe("quem a fila pega", () => {
	it("pendente sem hora marcada é agora", () => {
		expect(estaNaVez(nota(), AGORA)).toBe(true);
	});

	it("falha com hora no futuro espera", () => {
		const n = nota({
			situacao: "failed",
			proximaTentativa: new Date("2026-09-01T18:05:00Z"),
		});
		expect(estaNaVez(n, AGORA)).toBe(false);
	});

	it("falha com hora vencida entra", () => {
		const n = nota({
			situacao: "failed",
			proximaTentativa: new Date("2026-09-01T17:59:00Z"),
		});
		expect(estaNaVez(n, AGORA)).toBe(true);
	});

	it("falha definitiva nunca volta", () => {
		expect(estaNaVez(nota({ situacao: "failed", falhaDefinitiva: true }), AGORA)).toBe(false);
	});

	it("emitida e cancelada ficam fora", () => {
		expect(estaNaVez(nota({ situacao: "issued" }), AGORA)).toBe(false);
		expect(estaNaVez(nota({ situacao: "cancelled" }), AGORA)).toBe(false);
	});

	it("em processamento não é pega de novo", () => {
		/** Duas emissões da mesma nota são dois documentos fiscais do mesmo fato. */
		expect(estaNaVez(nota({ situacao: "processing" }), AGORA)).toBe(false);
	});
});

describe("a frase para a recepção", () => {
	it("não usa jargão de provedor", () => {
		for (const s of ["pending", "processing", "issued", "failed", "cancelled"] as const) {
			const f = fraseDaNota(nota({ situacao: s }));
			expect(f).not.toMatch(/http|422|endpoint|api|json/i);
		}
	});

	it("falha definitiva pede ação; temporária diz que continua tentando", () => {
		expect(
			fraseDaNota(nota({ situacao: "failed", falhaDefinitiva: true, ultimoErro: "CNAE." })),
		).toMatch(/não emitida/);
		expect(fraseDaNota(nota({ situacao: "failed", ultimoErro: "Fora do ar." }))).toMatch(
			/ainda não emitida/,
		);
	});
});

describe("a referência", () => {
	it("é estável para a mesma venda", () => {
		/**
		 * Segunda chamada com a mesma referência é reconhecida como a mesma
		 * nota. É isso que impede uma retentativa depois de resposta perdida
		 * virar documento fiscal duplicado.
		 */
		expect(referenciaDaVenda("v1")).toBe(referenciaDaVenda("v1"));
	});

	it("é diferente para vendas diferentes", () => {
		expect(referenciaDaVenda("v1")).not.toBe(referenciaDaVenda("v2"));
	});
});
