import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * O link de consentimento de contato.
 *
 * A **regra** de quem pode receber mensagem mora em `consentimento.ts`, e é ela
 * que o guarda-corpo lê. Este arquivo é o outro lado: como uma pessoa que ainda
 * não autorizou passa a ter autorizado. Os dois se encontram em
 * `clients.consent_contact`, e é de propósito que só este caminho a escreve.
 *
 * A base importada do Belle chega **sem consentimento**: 1.365 de 1.378
 * clientes, porque o Belle não exporta essa coluna. O guarda-corpo bloqueia
 * todas, e está certo — consentimento é jurídico, não é dado que se assume. Não
 * existe importação, migração ou botão de "marcar todo mundo" que resolva isso
 * honestamente.
 *
 * O que resolve é perguntar. A clínica manda um link, a pessoa abre e decide.
 * O que fica guardado é **quando** ela decidiu, **o que** ela decidiu, e por
 * qual link — que é a prova que a LGPD pede no art. 8º §1º.
 *
 * ## O que este arquivo não guarda, de propósito
 *
 * **IP e navegador.** Fortaleceriam a prova e são dado pessoal novo, com
 * retenção própria e um caminho a mais para anonimizar. O link já amarra a
 * decisão ao aparelho que o recebeu; o ganho não paga a coluna.
 */

/**
 * 32 bytes. Adivinhar um é procurar em 2^256 — não há o que limitar por
 * tentativa, e limitar daria a quem tenta a informação de que existe algo ali.
 */
const BYTES_DO_TOKEN = 32;

/** Trinta dias. Link de opt-in eterno é porta aberta que ninguém lembra de fechar. */
export const DIAS_DE_VALIDADE = 30;

export type DecisaoDeContato = "granted" | "refused";

export interface LinkNovo {
	/** Vai na URL. **Nunca é guardado** — o banco só vê o resumo. */
	token: string;
	/** SHA-256 do token. É isto que a tabela guarda. */
	hash: Buffer;
	expiraEm: Date;
}

/**
 * Um link novo.
 *
 * O token vai para a URL e o **resumo** vai para o banco, como senha. Link
 * aparece em log de servidor, em histórico de navegador e na prévia do
 * WhatsApp; guardar o valor cru seria guardar a chave junto da fechadura.
 */
export function novoLink(agora: Date): LinkNovo {
	const token = randomBytes(BYTES_DO_TOKEN).toString("base64url");
	return {
		token,
		hash: resumoDoToken(token),
		expiraEm: new Date(agora.getTime() + DIAS_DE_VALIDADE * 24 * 60 * 60 * 1000),
	};
}

export function resumoDoToken(token: string): Buffer {
	return createHash("sha256").update(token).digest();
}

/**
 * Compara em tempo constante.
 *
 * A busca no banco é por índice sobre o resumo, então o `=` do Postgres já
 * decide. Isto existe para o caminho em que alguém compare em JavaScript um
 * dia — e para que a comparação certa seja a que está à mão.
 */
export function mesmoToken(a: Buffer, b: Buffer): boolean {
	return a.length === b.length && timingSafeEqual(a, b);
}

export type EstadoDoLink = "valido" | "expirado" | "ja_decidido" | "desconhecido";

export interface LinkParaAvaliar {
	expiraEm: Date;
	decididoEm: Date | null;
}

export function estadoDoLink(link: LinkParaAvaliar | null, agora: Date): EstadoDoLink {
	if (link === null) return "desconhecido";
	if (link.decididoEm !== null) return "ja_decidido";
	if (link.expiraEm.getTime() <= agora.getTime()) return "expirado";
	return "valido";
}

/**
 * O que a página pública mostra, por estado.
 *
 * **Token desconhecido e token expirado dizem a mesma coisa.** Distinguir os
 * dois conta a quem está tentando que aquele endereço já existiu — e não ajuda
 * em nada quem chegou pelo link certo, porque para essa pessoa o caminho é o
 * mesmo: pedir um link novo à clínica.
 */
export const RECADO: Record<Exclude<EstadoDoLink, "valido">, string> = {
	expirado: "Este link não vale mais. Peça um novo à clínica.",
	desconhecido: "Este link não vale mais. Peça um novo à clínica.",
	ja_decidido: "Sua resposta já foi registrada. Obrigado.",
};

/** O que a pessoa lê depois de decidir. Curto, e sem entusiasmo. */
export const CONFIRMACAO: Record<DecisaoDeContato, string> = {
	granted: "Pronto. A clínica pode entrar em contato com você.",
	refused: "Pronto. A clínica não vai entrar em contato com você.",
};

export function ehDecisao(v: string): v is DecisaoDeContato {
	return v === "granted" || v === "refused";
}

/**
 * O endereço do link.
 *
 * A clínica vai na URL porque a página é **pública** e não tem sessão para
 * dizer de quem é o token. A alternativa seria uma tabela de roteamento no
 * banco de controle, com o mesmo token repetido em dois lugares e duas chances
 * de eles divergirem. O id da clínica é opaco e a página já mostra o nome dela.
 */
export function urlDoLink(base: string, tenantId: string, token: string): string {
	return `${base.replace(/\/+$/, "")}/c/${tenantId}/${token}`;
}
