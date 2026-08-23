import { randomBytes, type ScryptOptions, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

/**
 * `promisify` perde a sobrecarga de 4 argumentos do `scrypt`, e é justamente
 * ela que aceita os parâmetros de custo. Envolver à mão custa cinco linhas.
 */
function scrypt(senha: string, sal: Buffer, tamanho: number, opts: ScryptOptions): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scryptCb(senha, sal, tamanho, opts, (erro, chave) =>
			erro ? reject(erro) : resolve(chave as Buffer),
		);
	});
}

/**
 * Hash de senha com scrypt da biblioteca padrão do Node.
 *
 * **Por que scrypt e não argon2id.** O argon2id é a recomendação mais atual,
 * mas em Node exige dependência nativa, que traz binário por plataforma,
 * problema de build no CI e mais uma coisa para manter. O scrypt está no
 * `node:crypto`, é um KDF sério e resistente a hardware dedicado, e é o que a
 * própria OWASP aceita como alternativa. Se um dia o argon2 entrar, o formato
 * abaixo já carrega o algoritmo no prefixo, então os dois coexistem sem
 * migração forçada.
 *
 * Formato: `scrypt$N$r$p$salt$hash`, tudo em base64url. Guardar os parâmetros
 * junto do hash é o que permite endurecê-los depois sem invalidar as senhas
 * que já existem.
 */

const N = 2 ** 15; // 32768
const R = 8;
const P = 1;
const TAM_CHAVE = 32;
const TAM_SAL = 16;

/** `maxmem` padrão do Node não cabe N=32768; 128*N*r*2 dá folga. */
const MAX_MEM = 128 * N * R * 2;

export async function hashPassword(senha: string): Promise<string> {
	const sal = randomBytes(TAM_SAL);
	const chave = await scrypt(senha.normalize("NFKC"), sal, TAM_CHAVE, {
		N,
		r: R,
		p: P,
		maxmem: MAX_MEM,
	});

	return ["scrypt", N, R, P, sal.toString("base64url"), chave.toString("base64url")].join("$");
}

/**
 * Confere a senha em tempo constante.
 *
 * Devolve `false` para hash malformado em vez de lançar: um registro corrompido
 * no banco não pode virar 500 numa tela de login, porque isso conta ao
 * atacante que aquele e-mail existe.
 */
export async function verifyPassword(senha: string, guardado: string): Promise<boolean> {
	const partes = guardado.split("$");
	if (partes.length !== 6 || partes[0] !== "scrypt") return false;

	const [, nStr, rStr, pStr, salB64, hashB64] = partes;
	const n = Number(nStr);
	const r = Number(rStr);
	const p = Number(pStr);
	if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;

	let esperado: Buffer;
	let sal: Buffer;
	try {
		esperado = Buffer.from(hashB64 as string, "base64url");
		sal = Buffer.from(salB64 as string, "base64url");
	} catch {
		return false;
	}
	if (esperado.length === 0 || sal.length === 0) return false;

	try {
		const chave = await scrypt(senha.normalize("NFKC"), sal, esperado.length, {
			N: n,
			r,
			p,
			maxmem: 128 * n * r * 2,
		});
		return timingSafeEqual(chave, esperado);
	} catch {
		return false;
	}
}

/**
 * Gasta o mesmo tempo de uma verificação real.
 *
 * O login chama isto quando o e-mail não existe. Sem isso, a diferença de
 * tempo entre "e-mail desconhecido" e "senha errada" enumera a base de
 * usuários — e a resposta HTTP idêntica não adianta nada se o relógio conta.
 */
export async function fakeVerify(): Promise<false> {
	await hashPassword("senha-que-nao-existe");
	return false;
}
