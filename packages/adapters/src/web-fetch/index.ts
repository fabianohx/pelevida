import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Baixa o link que a clínica cadastrou e devolve texto.
 *
 * **O endereço vem de fora**, digitado por uma recepcionista numa tela. Isso faz
 * deste arquivo um pedido HTTP que um estranho controla, de dentro da nossa
 * rede — o padrão que a literatura chama de SSRF. Sem trava, colar
 * `http://169.254.169.254/latest/meta-data/` numa clínica faria o servidor
 * buscar a credencial da própria instância e guardá-la no acervo, de onde um
 * agente a leria em voz alta.
 *
 * As travas, todas obrigatórias e nenhuma configurável pela clínica:
 *
 * - **Só `http` e `https`.** `file://` leria o disco; `gopher://` e amigos são
 *   como se contorna proxy.
 * - **Nenhum endereço privado**, conferido depois de resolver o DNS. Conferir o
 *   nome não basta: um domínio público pode apontar para `127.0.0.1`, e é
 *   exatamente assim que o ataque é escrito.
 * - **Redirecionamento é seguido à mão**, com a mesma conferência a cada salto.
 *   `fetch` com `redirect: "follow"` pularia direto para o destino interno.
 * - **Teto de bytes e de tempo.** Um arquivo infinito derruba o worker; um
 *   servidor que nunca responde o prende para sempre.
 */

export interface OpcoesDoBuscador {
	/** Teto de bytes lidos. Acima disso, corta e usa o que veio. */
	maxBytes?: number;
	/** Teto de tempo, por salto. */
	timeoutMs?: number;
	/** Quantos redirecionamentos seguir. */
	maxSaltos?: number;
	/** Injetado nos testes: resolve o nome para IPs. */
	resolver?: (nome: string) => Promise<string[]>;
	/** Injetado nos testes, para não depender de rede. */
	transporte?: typeof fetch;
}

export class LinkRecusadoError extends Error {
	constructor(readonly motivo: string) {
		super(motivo);
		this.name = "LinkRecusadoError";
	}
}

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 15_000;
const MAX_SALTOS = 3;

/**
 * Faixas que nunca podem ser alcançadas a partir de um link de clínica.
 *
 * Escrito por comparação numérica e não por texto: `0177.0.0.1` e
 * `2130706433` são `127.0.0.1` e passariam por qualquer teste de prefixo.
 */
function ehPrivado(ip: string): boolean {
	if (isIP(ip) === 6) {
		const v = ip.toLowerCase();
		if (v === "::1" || v === "::") return true;
		// Local ao enlace (fe80::/10) e único-local (fc00::/7).
		if (v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) {
			return true;
		}
		if (v.startsWith("fc") || v.startsWith("fd")) return true;
		/**
		 * IPv4 embutido em IPv6 — `::ffff:127.0.0.1` alcança a mesma máquina.
		 *
		 * Precisa das duas formas porque `new URL()` **normaliza** a decimal para
		 * hexadecimal: `::ffff:127.0.0.1` chega aqui como `::ffff:7f00:1`. Casar
		 * só a decimal deixava o caminho aberto, e foi o teste que mostrou.
		 */
		const decimal = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
		if (decimal) return ehPrivado(decimal);

		const hex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
		if (hex?.[1] && hex[2]) {
			const alto = Number.parseInt(hex[1], 16);
			const baixo = Number.parseInt(hex[2], 16);
			return ehPrivado(`${alto >> 8}.${alto & 255}.${baixo >> 8}.${baixo & 255}`);
		}
		return false;
	}

	const o = ip.split(".").map(Number);
	const [a, b] = o;
	if (o.length !== 4 || a === undefined || b === undefined) return true;

	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true; // metadados de nuvem
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
	if (a >= 224) return true; // multicast e reservado
	return false;
}

async function conferirDestino(u: URL, resolver: NonNullable<OpcoesDoBuscador["resolver"]>) {
	if (u.protocol !== "http:" && u.protocol !== "https:") {
		throw new LinkRecusadoError(
			`Só endereço http ou https. Este é ${u.protocol.replace(":", "")}.`,
		);
	}

	const host = u.hostname.replace(/^\[|\]$/g, "");
	const ips = isIP(host) ? [host] : await resolver(host).catch(() => []);

	if (ips.length === 0) {
		throw new LinkRecusadoError("Não foi possível resolver o endereço deste link.");
	}
	/**
	 * **Todos** os IPs, não o primeiro. Um nome que resolve para um endereço
	 * público e um interno seria aceito olhando só o primeiro, e qual deles o
	 * sistema operacional escolhe na hora de conectar não é nossa decisão.
	 */
	if (ips.some(ehPrivado)) {
		throw new LinkRecusadoError("Este link aponta para um endereço interno da rede.");
	}
}

/** Tira script, style e marcação, e junta o que sobrou em texto legível. */
export function textoDoHtml(html: string): string {
	return (
		html
			.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
			.replace(/<!--[\s\S]*?-->/g, " ")
			// Quebra de bloco vira quebra de linha: sem isso o documento inteiro
			// vira um parágrafo só e o corte em trechos perde todo o sentido.
			.replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)\s*\/?>/gi, "\n")
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<[^>]+>/g, " ")
			.replace(/&nbsp;/gi, " ")
			.replace(/&amp;/gi, "&")
			.replace(/&lt;/gi, "<")
			.replace(/&gt;/gi, ">")
			.replace(/&quot;/gi, '"')
			.replace(/&#39;/gi, "'")
			.replace(/[ \t]+/g, " ")
			// A tag de abertura do bloco seguinte vira espaço, e ele encosta na
			// quebra que a tag de fechamento acabou de produzir. Sem esta linha todo
			// parágrafo começa com um espaço solto.
			.replace(/[ \t]*\n[ \t]*/g, "\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim()
	);
}

export function buscadorWeb(opts: OpcoesDoBuscador = {}) {
	const maxBytes = opts.maxBytes ?? MAX_BYTES;
	const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
	const maxSaltos = opts.maxSaltos ?? MAX_SALTOS;
	const http = opts.transporte ?? fetch;
	const resolver =
		opts.resolver ??
		(async (nome: string) => (await lookup(nome, { all: true })).map((e) => e.address));

	return async function buscar(locator: string): Promise<{ texto: string; bytes: number }> {
		let url: URL;
		try {
			url = new URL(locator);
		} catch {
			throw new LinkRecusadoError("Endereço inválido.");
		}

		for (let salto = 0; salto <= maxSaltos; salto++) {
			await conferirDestino(url, resolver);

			const sinal = AbortSignal.timeout(timeoutMs);
			const r = await http(url, { redirect: "manual", signal: sinal });

			if (r.status >= 300 && r.status < 400) {
				const proximo = r.headers.get("location");
				if (!proximo) throw new LinkRecusadoError(`O servidor respondeu ${r.status} sem destino.`);
				url = new URL(proximo, url);
				continue;
			}

			if (!r.ok) {
				throw new LinkRecusadoError(`O endereço respondeu ${r.status}.`);
			}

			const bruto = await lerAteOTeto(r, maxBytes);
			const tipo = r.headers.get("content-type") ?? "";
			const texto = tipo.includes("html") ? textoDoHtml(bruto) : bruto;
			return { texto, bytes: Buffer.byteLength(bruto) };
		}

		throw new LinkRecusadoError(`O link redireciona mais de ${maxSaltos} vezes.`);
	};
}

/**
 * Lê no máximo `maxBytes` e para.
 *
 * `r.text()` leria o corpo inteiro antes de a gente poder reclamar do tamanho —
 * e é o corpo inteiro que estoura a memória do worker.
 */
async function lerAteOTeto(r: Response, maxBytes: number): Promise<string> {
	const corpo = r.body;
	if (!corpo) return "";

	const leitor = corpo.getReader();
	const pedacos: Uint8Array[] = [];
	let total = 0;

	while (total < maxBytes) {
		const { done, value } = await leitor.read();
		if (done) break;
		if (value) {
			pedacos.push(value);
			total += value.byteLength;
		}
	}
	await leitor.cancel().catch(() => {});

	return new TextDecoder().decode(Buffer.concat(pedacos).subarray(0, maxBytes));
}
