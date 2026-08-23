import { describe, expect, it } from "vitest";
import { buscadorWeb, LinkRecusadoError, textoDoHtml } from "./index";

/**
 * O buscador de link.
 *
 * A maior parte destes testes é sobre **recusar**, e não sobre baixar. O
 * endereço é digitado por alguém de fora numa tela, e o pedido sai de dentro da
 * nossa rede: cada caso aqui é um jeito conhecido de fazer o servidor buscar
 * algo que ninguém deveria alcançar.
 */

const respostaOk = (corpo: string, tipo = "text/plain") =>
	new Response(corpo, { status: 200, headers: { "content-type": tipo } });

function buscador(resposta: (url: URL) => Response, opts: { ips?: Record<string, string[]> } = {}) {
	return buscadorWeb({
		resolver: async (nome) => opts.ips?.[nome] ?? ["93.184.216.34"],
		transporte: (async (entrada: unknown) => resposta(new URL(String(entrada)))) as typeof fetch,
	});
}

describe("recusa o que não pode alcançar", () => {
	it.each([
		["file:///etc/passwd", "esquema de arquivo"],
		["gopher://interno/", "esquema exótico"],
		["ftp://interno/x", "ftp"],
	])("recusa %s (%s)", async (endereco) => {
		await expect(buscador(() => respostaOk("x"))(endereco)).rejects.toThrow(LinkRecusadoError);
	});

	it.each([
		["127.0.0.1", "a própria máquina"],
		["10.0.0.5", "rede privada"],
		["172.16.3.9", "rede privada"],
		["192.168.1.1", "rede doméstica"],
		["169.254.169.254", "metadados de nuvem"],
		["100.64.0.1", "CGNAT"],
		["0.0.0.0", "rota padrão"],
	])("recusa o IP %s (%s)", async (ip) => {
		await expect(buscador(() => respostaOk("x"))(`http://${ip}/`)).rejects.toThrow(
			/endereço interno/,
		);
	});

	/**
	 * O caso que faz a conferência ter que vir **depois** do DNS: o nome é
	 * público e inofensivo, e o endereço para onde ele aponta não é.
	 */
	it("recusa nome público que resolve para endereço interno", async () => {
		const b = buscador(() => respostaOk("segredo"), { ips: { "inocente.br": ["127.0.0.1"] } });
		await expect(b("https://inocente.br/")).rejects.toThrow(/endereço interno/);
	});

	/** Um nome pode devolver vários IPs, e quem escolhe não somos nós. */
	it("recusa quando um dos IPs é interno, mesmo com outro público", async () => {
		const b = buscador(() => respostaOk("x"), {
			ips: { "misto.br": ["93.184.216.34", "10.1.2.3"] },
		});
		await expect(b("https://misto.br/")).rejects.toThrow(/endereço interno/);
	});

	it("recusa IPv6 local", async () => {
		await expect(buscador(() => respostaOk("x"))("http://[::1]/")).rejects.toThrow(
			/endereço interno/,
		);
	});

	/** `::ffff:127.0.0.1` alcança a mesma máquina por outro caminho. */
	it("recusa IPv4 embutido em IPv6", async () => {
		await expect(buscador(() => respostaOk("x"))("http://[::ffff:127.0.0.1]/")).rejects.toThrow(
			/endereço interno/,
		);
	});

	/**
	 * O salto é onde a trava costuma vazar: o primeiro endereço é público, e o
	 * `Location` aponta para dentro. Só falha se cada salto for conferido.
	 */
	it("recusa redirecionamento para endereço interno", async () => {
		const b = buscador(
			(u) =>
				u.hostname === "publico.br"
					? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } })
					: respostaOk("credencial da instância"),
			{ ips: { "publico.br": ["93.184.216.34"] } },
		);
		await expect(b("https://publico.br/")).rejects.toThrow(/endereço interno/);
	});

	it("desiste depois de redirecionar demais", async () => {
		const b = buscador(
			(u) =>
				new Response(null, {
					status: 302,
					headers: { location: `https://publico.br/${u.pathname}x` },
				}),
			{ ips: { "publico.br": ["93.184.216.34"] } },
		);
		await expect(b("https://publico.br/")).rejects.toThrow(/redireciona mais de/);
	});

	it("recusa nome que não resolve", async () => {
		const b = buscadorWeb({
			resolver: async () => [],
			transporte: (async () => respostaOk("x")) as typeof fetch,
		});
		await expect(b("https://nao-existe.invalido/")).rejects.toThrow(/resolver o endereço/);
	});

	it("recusa erro do servidor com o código na mensagem", async () => {
		const b = buscador(() => new Response("nao", { status: 404 }));
		await expect(b("https://publico.br/x")).rejects.toThrow(/respondeu 404/);
	});
});

describe("o que ele traz quando pode", () => {
	it("devolve texto puro como veio", async () => {
		const b = buscador(() => respostaOk("Protocolo de microagulhamento: 30 dias."));
		const r = await b("https://publico.br/protocolo.txt");
		expect(r.texto).toBe("Protocolo de microagulhamento: 30 dias.");
		expect(r.bytes).toBe(39);
	});

	it("segue redirecionamento para endereço público", async () => {
		const b = buscador((u) =>
			u.pathname === "/velho"
				? new Response(null, { status: 301, headers: { location: "/novo" } })
				: respostaOk("chegou"),
		);
		expect((await b("https://publico.br/velho")).texto).toBe("chegou");
	});

	/**
	 * Corta no teto em vez de ler tudo. Um arquivo sem fim não pode derrubar o
	 * worker que atende a frota inteira.
	 */
	it("para no teto de bytes", async () => {
		const b = buscadorWeb({
			maxBytes: 10,
			resolver: async () => ["93.184.216.34"],
			transporte: (async () => respostaOk("a".repeat(5000))) as typeof fetch,
		});
		expect((await b("https://publico.br/grande")).texto).toHaveLength(10);
	});
});

describe("html vira texto legível", () => {
	it("descarta script e style, com o conteúdo deles", () => {
		const t = textoDoHtml(
			"<html><head><style>.a{color:red}</style><script>alert(1)</script></head>" +
				"<body><p>Botox custa mil e duzentos.</p></body></html>",
		);
		expect(t).toBe("Botox custa mil e duzentos.");
	});

	/**
	 * Sem isso o documento inteiro vira um parágrafo só, e o corte em trechos
	 * fatia no meio de frases — o trecho recuperado deixa de fazer sentido.
	 */
	it("bloco vira quebra de linha, e não espaço", () => {
		const t = textoDoHtml("<p>Primeiro</p><p>Segundo</p>");
		expect(t).toBe("Primeiro\nSegundo");
	});

	it("desfaz as entidades comuns", () => {
		expect(textoDoHtml("<p>Peeling &amp; limpeza&nbsp;de pele</p>")).toBe(
			"Peeling & limpeza de pele",
		);
	});

	it("não deixa marcação passar", () => {
		expect(textoDoHtml('<div class="x"><span data-y="1">oi</span></div>')).toBe("oi");
	});
});
