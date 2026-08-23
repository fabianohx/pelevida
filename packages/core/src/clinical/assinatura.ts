import { createHash } from "node:crypto";

/**
 * Assinatura e cadeia de evidência.
 *
 * O que a lei pede (MP 2.200-2, art. 10 §2º) é que as partes tenham aceitado o
 * meio e que a integridade seja demonstrável. Assinatura na tela sozinha não
 * demonstra nada: um PNG de rabisco é trivial de recriar. O que demonstra é a
 * **cadeia** — cada documento carrega o hash do anterior, então alterar um
 * documento antigo quebra a conferência de todos os que vieram depois.
 *
 * Alterar um só é fácil. Alterar todos, na ordem, mantendo cada elo, é
 * reescrever a tabela inteira — e é isso que separa "não editamos" de "não dá
 * para editar sem aparecer".
 */

export type MetodoDeIdentidade = "in_person" | "sms_otp" | "email_link";

export const NOME_DO_METODO_DE_IDENTIDADE: Record<MetodoDeIdentidade, string> = {
	in_person: "Presencial, na clínica",
	sms_otp: "Código por SMS",
	email_link: "Link por e-mail",
};

export interface Evidencia {
	assinadoEm: Date;
	ip: string;
	userAgent: string;
	metodo: MetodoDeIdentidade;
	/** O que prova o método: número mascarado, e-mail, nome de quem conferiu. */
	prova: Record<string, string> | null;
}

export interface DocumentoAssinado {
	id: string;
	clientId: string;
	templateId: string;
	templateVersion: number;
	corpo: string;
	assinaturaPng: Uint8Array;
	evidencia: Evidencia;
	contentHash: Uint8Array;
	chainPrevHash: Uint8Array | null;
	chainHash: Uint8Array;
	chainSeq: number;
}

/**
 * O hash do documento: texto **e** assinatura.
 *
 * Os dois juntos porque trocar a assinatura mantendo o texto é a fraude óbvia,
 * e trocar o texto mantendo a assinatura é a fraude perigosa. Hash de um só
 * cobre metade.
 */
export function hashDoDocumento(corpo: string, assinaturaPng: Uint8Array): Buffer {
	return createHash("sha256").update(corpo, "utf8").update(assinaturaPng).digest();
}

/** O elo: o hash deste documento, amarrado ao anterior. */
export function hashDaCadeia(contentHash: Uint8Array, anterior: Uint8Array | null): Buffer {
	const h = createHash("sha256").update(contentHash);
	/**
	 * O primeiro elo usa uma âncora fixa em vez de nada. Sem ela, o primeiro
	 * `chain_hash` seria só `sha256(content_hash)` — e qualquer documento
	 * poderia ser apresentado como o primeiro da cadeia.
	 */
	h.update(anterior ?? Buffer.from("pelevia:inicio-da-cadeia", "utf8"));
	return h.digest();
}

export interface PedidoDeAssinatura {
	clientId: string;
	templateId: string;
	templateVersion: number;
	corpo: string;
	assinaturaPng: Uint8Array;
	evidencia: Evidencia;
}

export type MotivoDeRecusaDeAssinatura =
	| "corpo_vazio"
	| "assinatura_vazia"
	| "sem_ip"
	| "sem_user_agent"
	| "prova_faltando";

export interface RecusaDeAssinatura {
	motivo: MotivoDeRecusaDeAssinatura;
	mensagem: string;
}

export interface AssinaturaParaGravar {
	clientId: string;
	templateId: string;
	templateVersion: number;
	corpo: string;
	assinaturaPng: Uint8Array;
	evidencia: Evidencia;
	contentHash: Buffer;
	chainPrevHash: Uint8Array | null;
	chainHash: Buffer;
}

export type ResultadoDaAssinatura =
	| { ok: true; documento: AssinaturaParaGravar }
	| { ok: false; recusas: RecusaDeAssinatura[] };

/**
 * Prepara o documento assinado.
 *
 * A evidência é obrigatória e é conferida aqui, não na tela: um documento
 * gravado sem IP ou sem agente é um documento que não serve de prova, e
 * descobrir isso no processo é tarde.
 */
export function prepararAssinatura(
	p: PedidoDeAssinatura,
	anterior: Uint8Array | null,
): ResultadoDaAssinatura {
	const recusas: RecusaDeAssinatura[] = [];

	if (p.corpo.trim() === "") {
		recusas.push({ motivo: "corpo_vazio", mensagem: "O documento está vazio." });
	}
	if (p.assinaturaPng.byteLength === 0) {
		recusas.push({ motivo: "assinatura_vazia", mensagem: "Falta a assinatura." });
	}
	if (p.evidencia.ip.trim() === "") {
		recusas.push({ motivo: "sem_ip", mensagem: "Não foi possível registrar o IP." });
	}
	if (p.evidencia.userAgent.trim() === "") {
		recusas.push({ motivo: "sem_user_agent", mensagem: "Não foi possível registrar o aparelho." });
	}
	/**
	 * Método remoto sem prova é assinatura sem identificação. Presencial
	 * dispensa: a prova é a pessoa ter estado lá, e quem responde é a clínica.
	 */
	if (p.evidencia.metodo !== "in_person" && !p.evidencia.prova) {
		recusas.push({
			motivo: "prova_faltando",
			mensagem: "Assinatura à distância precisa registrar como a pessoa foi identificada.",
		});
	}

	if (recusas.length > 0) return { ok: false, recusas };

	const contentHash = hashDoDocumento(p.corpo, p.assinaturaPng);
	return {
		ok: true,
		documento: {
			...p,
			contentHash,
			chainPrevHash: anterior,
			chainHash: hashDaCadeia(contentHash, anterior),
		},
	};
}

// ── conferência ───────────────────────────────────────────────────────

export type MotivoDaQuebra =
	| "conteudo_alterado"
	| "elo_nao_bate"
	| "elo_anterior_errado"
	| "ordem_quebrada";

export interface Quebra {
	documentoId: string;
	chainSeq: number;
	motivo: MotivoDaQuebra;
	mensagem: string;
}

/**
 * Confere a cadeia inteira.
 *
 * Devolve **todas** as quebras, não a primeira. Numa auditoria, saber que a
 * cadeia quebrou no documento 40 e voltou a fechar no 41 é diferente de saber
 * que quebrou do 40 em diante — a primeira é uma linha adulterada, a segunda é
 * a tabela reescrita.
 */
export function conferirCadeia(cadeia: readonly DocumentoAssinado[]): Quebra[] {
	const quebras: Quebra[] = [];
	const emOrdem = [...cadeia].sort((a, b) => a.chainSeq - b.chainSeq);
	let esperadoAnterior: Uint8Array | null = null;

	for (let i = 0; i < emOrdem.length; i++) {
		const d = emOrdem[i] as DocumentoAssinado;

		const conteudo = hashDoDocumento(d.corpo, d.assinaturaPng);
		if (!iguais(conteudo, d.contentHash)) {
			quebras.push({
				documentoId: d.id,
				chainSeq: d.chainSeq,
				motivo: "conteudo_alterado",
				mensagem: "O texto ou a assinatura mudaram depois de gravados.",
			});
		}

		if (!iguais(d.chainPrevHash, esperadoAnterior)) {
			quebras.push({
				documentoId: d.id,
				chainSeq: d.chainSeq,
				motivo: "elo_anterior_errado",
				mensagem: "Este documento não aponta para o anterior da cadeia.",
			});
		}

		const elo = hashDaCadeia(d.contentHash, d.chainPrevHash);
		if (!iguais(elo, d.chainHash)) {
			quebras.push({
				documentoId: d.id,
				chainSeq: d.chainSeq,
				motivo: "elo_nao_bate",
				mensagem: "O elo da cadeia não confere com o conteúdo.",
			});
		}

		esperadoAnterior = d.chainHash;
	}

	return quebras;
}

function iguais(a: Uint8Array | null, b: Uint8Array | null): boolean {
	if (a === null || b === null) return a === b;
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
	return diff === 0;
}

/**
 * A frase da evidência, para a tela e para o PDF.
 *
 * É o parágrafo que um advogado lê. Diz o método, quando, de onde e que o
 * conteúdo é conferível — os quatro pontos do art. 10 §2º, em português.
 */
export function fraseDaEvidencia(d: DocumentoAssinado): string {
	const quando = new Intl.DateTimeFormat("pt-BR", {
		dateStyle: "long",
		timeStyle: "short",
		timeZone: "America/Sao_Paulo",
	}).format(d.evidencia.assinadoEm);

	const como = NOME_DO_METODO_DE_IDENTIDADE[d.evidencia.metodo];
	const hash = Buffer.from(d.contentHash).toString("hex").slice(0, 16);

	return (
		`Assinado em ${quando}, por ${como.toLowerCase()}, a partir do IP ${d.evidencia.ip}. ` +
		`Conteúdo verificável pelo código ${hash}.`
	);
}
