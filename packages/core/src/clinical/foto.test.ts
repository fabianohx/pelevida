import { describe, expect, it } from "vitest";
import { BYTES_MAXIMOS, chaveDaFoto, conferirFoto, momentoDaChave } from "./foto";

const foto = (over: Partial<{ nome: string; mime: string; bytes: number }> = {}) => ({
	nome: "IMG_4210.jpg",
	mime: "image/jpeg",
	bytes: 2_400_000,
	...over,
});

describe("conferir a foto que veio do celular", () => {
	it("JPEG comum passa", () => {
		expect(conferirFoto(foto()).ok).toBe(true);
	});

	it("HEIC do iPhone passa", () => {
		/** É o formato padrão da câmera do iPhone. Recusar é recusar metade dos aparelhos. */
		expect(conferirFoto(foto({ mime: "image/heic", nome: "IMG_4210.HEIC" })).ok).toBe(true);
	});

	it("maiúsculas no mime não recusam a foto", () => {
		expect(conferirFoto(foto({ mime: "IMAGE/JPEG" })).ok).toBe(true);
	});

	it("PDF é recusado com frase que a profissional entende", () => {
		const r = conferirFoto(foto({ mime: "application/pdf" }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("tipo_nao_aceito");
		expect(r.mensagem).not.toMatch(/mime|MIME/);
	});

	it("arquivo vazio é recusado", () => {
		const r = conferirFoto(foto({ bytes: 0 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.motivo).toBe("vazia");
	});

	it("foto de 8 MB passa", () => {
		/**
		 * Câmera traseira moderna passa de 8 MB sem esforço. Cortar em 5
		 * rejeitaria foto legítima na frente da cliente.
		 */
		expect(conferirFoto(foto({ bytes: 8 * 1024 * 1024 })).ok).toBe(true);
	});

	it("acima do limite é recusado, e a mensagem diz o tamanho", () => {
		const r = conferirFoto(foto({ bytes: BYTES_MAXIMOS + 1 }));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.mensagem).toMatch(/20 MB/);
	});
});

describe("a chave do objeto", () => {
	const chave = chaveDaFoto("clinic_a1b2c3", "reg-99", "antes", "k7", "image/jpeg");

	it("não carrega nome de pessoa", () => {
		/**
		 * Chave de objeto aparece em log de acesso, em URL e em mensagem de
		 * erro. "maria-souza-antes.jpg" num log é vazamento com data marcada.
		 */
		expect(chave).toBe("clinic_a1b2c3/clinico/reg-99/antes-k7.jpg");
	});

	it("começa pelo schema da clínica, para o prefixo isolar", () => {
		expect(chave.startsWith("clinic_a1b2c3/")).toBe(true);
	});

	it("a extensão segue o mime, não o nome do arquivo", () => {
		expect(chaveDaFoto("c", "r", "depois", "k", "image/heic")).toMatch(/\.heic$/);
	});

	it("mime desconhecido vira .bin em vez de quebrar", () => {
		expect(chaveDaFoto("c", "r", "antes", "k", "image/avif")).toMatch(/\.bin$/);
	});

	it("o momento é legível de volta a partir da chave", () => {
		/**
		 * O guarda-corpo precisa recusar foto de antes e depois em mensagem
		 * promocional sem ter que abrir o arquivo.
		 */
		expect(momentoDaChave(chave)).toBe("antes");
		expect(momentoDaChave(chaveDaFoto("c", "r", "depois", "k", "image/png"))).toBe("depois");
	});

	it("chave de outra coisa não finge ser foto", () => {
		expect(momentoDaChave("clinic_a/documentos/termo.pdf")).toBeNull();
	});
});
