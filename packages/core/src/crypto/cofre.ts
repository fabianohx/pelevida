import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Cifra em repouso para credencial de terceiro.
 *
 * O refresh token do Google vale mais que a senha da clínica: com ele se lê e
 * escreve na agenda de alguém sem passar por login nenhum. Guardar em claro no
 * `jsonb` significa que um dump de banco — backup, cópia para homologação,
 * exportação de suporte — carrega a chave da agenda de todo mundo.
 *
 * AES-256-GCM: cifra e autentica. Um texto adulterado falha na decifragem em
 * vez de devolver lixo silenciosamente.
 *
 * Formato: `v1.<nonce>.<tag>.<texto>`, tudo em base64url. A versão no começo é
 * o que permitirá trocar de algoritmo sem precisar decifrar tudo de uma vez.
 */

const VERSAO = "v1";
const TAM_NONCE = 12;
const TAM_TAG = 16;
const TAM_CHAVE = 32;
/** Sal fixo: a chave-mestra já é aleatória; o sal aqui só deriva 32 bytes dela. */
const SAL = Buffer.from("pelevia.cofre.v1");

export class ChaveDoCofreAusenteError extends Error {
	constructor() {
		super(
			"VAULT_KEY ausente ou com menos de 32 caracteres. Sem ela, credencial de " +
				"terceiro seria gravada em claro — e um dump de banco viraria a chave da " +
				"agenda de todas as clínicas.",
		);
		this.name = "ChaveDoCofreAusenteError";
	}
}

export class TextoCifradoInvalidoError extends Error {
	constructor(motivo: string) {
		super(`Não foi possível decifrar: ${motivo}.`);
		this.name = "TextoCifradoInvalidoError";
	}
}

function derivar(chaveMestra: string): Buffer {
	if (!chaveMestra || chaveMestra.length < 32) throw new ChaveDoCofreAusenteError();
	return scryptSync(chaveMestra, SAL, TAM_CHAVE);
}

export function cifrar(texto: string, chaveMestra: string): string {
	const chave = derivar(chaveMestra);
	const nonce = randomBytes(TAM_NONCE);
	const c = createCipheriv("aes-256-gcm", chave, nonce);
	const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);

	return [
		VERSAO,
		nonce.toString("base64url"),
		c.getAuthTag().toString("base64url"),
		dados.toString("base64url"),
	].join(".");
}

export function decifrar(cifrado: string, chaveMestra: string): string {
	const partes = cifrado.split(".");
	if (partes.length !== 4 || partes[0] !== VERSAO) {
		throw new TextoCifradoInvalidoError("formato desconhecido");
	}

	const chave = derivar(chaveMestra);
	let nonce: Buffer;
	let tag: Buffer;
	let dados: Buffer;
	try {
		nonce = Buffer.from(partes[1] as string, "base64url");
		tag = Buffer.from(partes[2] as string, "base64url");
		dados = Buffer.from(partes[3] as string, "base64url");
	} catch {
		throw new TextoCifradoInvalidoError("base64 inválido");
	}
	if (nonce.length !== TAM_NONCE || tag.length !== TAM_TAG) {
		throw new TextoCifradoInvalidoError("nonce ou tag com tamanho errado");
	}

	const d = createDecipheriv("aes-256-gcm", chave, nonce);
	d.setAuthTag(tag);
	try {
		return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
	} catch {
		// GCM autentica: adulterar o texto falha aqui em vez de devolver lixo.
		throw new TextoCifradoInvalidoError("texto adulterado ou chave errada");
	}
}

/**
 * Redige um segredo para log.
 *
 * Existe porque a tentação, ao depurar sincronização, é imprimir o objeto de
 * credencial inteiro. Isso põe o refresh token no arquivo de log — que é
 * copiado, agregado e mandado para serviço de observabilidade de terceiro.
 */
export function redigir(segredo: string | null | undefined): string {
	if (!segredo) return "(vazio)";
	return `${segredo.slice(0, 4)}…${segredo.length} chars`;
}
