import { describe, expect, it } from "vitest";
import {
	conferirCadeia,
	type DocumentoAssinado,
	type Evidencia,
	fraseDaEvidencia,
	hashDaCadeia,
	hashDoDocumento,
	prepararAssinatura,
} from "./assinatura";

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

const evidencia = (over: Partial<Evidencia> = {}): Evidencia => ({
	assinadoEm: new Date("2026-08-22T17:30:00Z"),
	ip: "189.4.10.22",
	userAgent: "Mozilla/5.0 (iPhone)",
	metodo: "in_person",
	prova: null,
	...over,
});

function assinar(corpo: string, anterior: Uint8Array | null) {
	const r = prepararAssinatura(
		{
			clientId: "c1",
			templateId: "t1",
			templateVersion: 1,
			corpo,
			assinaturaPng: PNG,
			evidencia: evidencia(),
		},
		anterior,
	);
	if (!r.ok) throw new Error(`recusado: ${JSON.stringify(r.recusas)}`);
	return r.documento;
}

/** Monta uma cadeia de N documentos, como o banco guardaria. */
function cadeia(quantos: number): DocumentoAssinado[] {
	const docs: DocumentoAssinado[] = [];
	let anterior: Uint8Array | null = null;

	for (let i = 0; i < quantos; i++) {
		const d = assinar(`Documento ${i}`, anterior);
		docs.push({
			id: `d${i}`,
			clientId: d.clientId,
			templateId: d.templateId,
			templateVersion: d.templateVersion,
			corpo: d.corpo,
			assinaturaPng: d.assinaturaPng,
			evidencia: d.evidencia,
			contentHash: d.contentHash,
			chainPrevHash: d.chainPrevHash,
			chainHash: d.chainHash,
			chainSeq: i + 1,
		});
		anterior = d.chainHash;
	}
	return docs;
}

describe("o hash do documento", () => {
	it("cobre texto e assinatura", () => {
		/**
		 * Trocar a assinatura mantendo o texto é a fraude óbvia; trocar o texto
		 * mantendo a assinatura é a perigosa. Hash de um só cobre metade.
		 */
		const base = hashDoDocumento("texto", PNG);
		expect(hashDoDocumento("outro", PNG).equals(base)).toBe(false);
		expect(hashDoDocumento("texto", new Uint8Array([9])).equals(base)).toBe(false);
	});

	it("o primeiro elo usa uma âncora, não vazio", () => {
		/**
		 * Sem âncora, o primeiro `chain_hash` seria só `sha256(content_hash)` — e
		 * qualquer documento poderia ser apresentado como o primeiro da cadeia.
		 */
		const c = hashDoDocumento("x", PNG);
		expect(hashDaCadeia(c, null).equals(c)).toBe(false);
	});
});

describe("preparar a assinatura", () => {
	it("um documento normal passa", () => {
		const d = assinar("Termo", null);
		expect(d.chainPrevHash).toBeNull();
		expect(d.chainHash).toHaveLength(32);
	});

	it("sem IP é recusado", () => {
		/** Documento sem IP não serve de prova, e descobrir isso no processo é tarde. */
		const r = prepararAssinatura(
			{
				clientId: "c1",
				templateId: "t1",
				templateVersion: 1,
				corpo: "x",
				assinaturaPng: PNG,
				evidencia: evidencia({ ip: "" }),
			},
			null,
		);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("sem_ip");
	});

	it("assinatura vazia é recusada", () => {
		const r = prepararAssinatura(
			{
				clientId: "c1",
				templateId: "t1",
				templateVersion: 1,
				corpo: "x",
				assinaturaPng: new Uint8Array(0),
				evidencia: evidencia(),
			},
			null,
		);
		expect(r.ok).toBe(false);
	});

	it("método remoto sem prova é recusado", () => {
		const r = prepararAssinatura(
			{
				clientId: "c1",
				templateId: "t1",
				templateVersion: 1,
				corpo: "x",
				assinaturaPng: PNG,
				evidencia: evidencia({ metodo: "sms_otp", prova: null }),
			},
			null,
		);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.recusas[0]?.motivo).toBe("prova_faltando");
	});

	it("presencial dispensa prova, porque a prova é ter estado lá", () => {
		expect(assinar("x", null).evidencia.metodo).toBe("in_person");
	});

	it("método remoto com prova passa", () => {
		const r = prepararAssinatura(
			{
				clientId: "c1",
				templateId: "t1",
				templateVersion: 1,
				corpo: "x",
				assinaturaPng: PNG,
				evidencia: evidencia({ metodo: "sms_otp", prova: { telefone: "***-4210" } }),
			},
			null,
		);
		expect(r.ok).toBe(true);
	});
});

describe("conferir a cadeia", () => {
	it("cadeia intacta não acusa nada", () => {
		expect(conferirCadeia(cadeia(5))).toEqual([]);
	});

	it("alterar o corpo de um documento quebra a conferência", () => {
		/** O critério da tarefa em uma linha. */
		const c = cadeia(5);
		(c[2] as DocumentoAssinado).corpo = "Documento adulterado";

		const quebras = conferirCadeia(c);
		expect(quebras.map((q) => q.motivo)).toContain("conteudo_alterado");
		expect(quebras[0]?.chainSeq).toBe(3);
	});

	it("alterar a assinatura também quebra", () => {
		const c = cadeia(3);
		(c[1] as DocumentoAssinado).assinaturaPng = new Uint8Array([1, 1, 1]);
		expect(conferirCadeia(c).map((q) => q.motivo)).toContain("conteudo_alterado");
	});

	it("recalcular o content_hash junto ainda quebra o elo seguinte", () => {
		/**
		 * A fraude esperta: alterar o texto **e** o hash do conteúdo. O elo
		 * seguinte aponta para o `chain_hash` antigo, e é ele que denuncia.
		 */
		const c = cadeia(4);
		const alvo = c[1] as DocumentoAssinado;
		alvo.corpo = "Adulterado";
		alvo.contentHash = hashDoDocumento(alvo.corpo, alvo.assinaturaPng);
		alvo.chainHash = hashDaCadeia(alvo.contentHash, alvo.chainPrevHash);

		const quebras = conferirCadeia(c);
		expect(quebras).not.toEqual([]);
		expect(quebras.map((q) => q.chainSeq)).toContain(3);
	});

	it("remover um documento do meio quebra a cadeia", () => {
		const c = cadeia(5);
		const semOMeio = [...c.slice(0, 2), ...c.slice(3)];
		expect(conferirCadeia(semOMeio).map((q) => q.motivo)).toContain("elo_anterior_errado");
	});

	it("devolve todas as quebras, não a primeira", () => {
		/**
		 * Quebrou no 40 e voltou a fechar no 41 é uma linha adulterada; quebrou
		 * do 40 em diante é a tabela reescrita. São investigações diferentes.
		 */
		const c = cadeia(6);
		(c[1] as DocumentoAssinado).corpo = "a";
		(c[4] as DocumentoAssinado).corpo = "b";

		const seqs = conferirCadeia(c)
			.filter((q) => q.motivo === "conteudo_alterado")
			.map((q) => q.chainSeq);
		expect(seqs).toEqual([2, 5]);
	});

	it("a ordem vem do chain_seq, não da ordem do array", () => {
		/** Dois documentos no mesmo instante deixariam a cadeia ambígua sem ele. */
		const c = cadeia(4);
		expect(conferirCadeia([...c].reverse())).toEqual([]);
	});

	it("cadeia vazia é uma cadeia válida", () => {
		expect(conferirCadeia([])).toEqual([]);
	});
});

describe("a frase da evidência", () => {
	it("diz método, quando, de onde e o código do conteúdo", () => {
		/** Os quatro pontos do art. 10 §2º da MP 2.200-2, em português. */
		const d = cadeia(1)[0] as DocumentoAssinado;
		const f = fraseDaEvidencia(d);
		expect(f).toMatch(/Assinado em/);
		expect(f).toMatch(/presencial/i);
		expect(f).toMatch(/189\.4\.10\.22/);
		expect(f).toMatch(/código [0-9a-f]{16}/);
	});
});
