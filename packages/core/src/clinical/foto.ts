/**
 * A foto de antes e depois.
 *
 * O aparelho da profissional manda o que a câmera do celular produzir, e o que
 * a câmera do celular produz é imprevisível: HEIC no iPhone, 12 MB de JPEG no
 * Android, e de vez em quando um PDF porque alguém errou o botão. As regras
 * daqui existem porque cada uma delas já custou um upload perdido em algum
 * sistema.
 */

export type MomentoDaFoto = "antes" | "depois";

/** O que a câmera de celular de fato produz, mais o que dá para exibir. */
export const MIMES_ACEITOS: readonly string[] = [
	"image/jpeg",
	"image/png",
	"image/heic",
	"image/webp",
];

/**
 * 20 MB.
 *
 * Um JPEG de câmera traseira moderna passa dos 8 MB sem esforço; cortar em 5
 * rejeitaria foto legítima na frente da cliente, que é o pior momento
 * possível para uma mensagem de erro.
 */
export const BYTES_MAXIMOS = 20 * 1024 * 1024;

export type MotivoDeRecusaDeFoto = "tipo_nao_aceito" | "vazia" | "grande_demais";

export interface FotoRecebida {
	nome: string;
	mime: string;
	bytes: number;
}

export type ResultadoDaFoto =
	| { ok: true }
	| { ok: false; motivo: MotivoDeRecusaDeFoto; mensagem: string };

export function conferirFoto(foto: FotoRecebida): ResultadoDaFoto {
	if (foto.bytes <= 0) {
		return { ok: false, motivo: "vazia", mensagem: "O arquivo chegou vazio. Tente tirar de novo." };
	}
	if (!MIMES_ACEITOS.includes(foto.mime.toLowerCase())) {
		return {
			ok: false,
			motivo: "tipo_nao_aceito",
			mensagem: "Esse arquivo não é uma foto. Use a câmera ou escolha uma imagem.",
		};
	}
	if (foto.bytes > BYTES_MAXIMOS) {
		const mb = Math.round(foto.bytes / 1024 / 1024);
		return {
			ok: false,
			motivo: "grande_demais",
			mensagem: `A foto tem ${mb} MB e o limite é 20 MB.`,
		};
	}
	return { ok: true };
}

const EXTENSAO: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/heic": "heic",
	"image/webp": "webp",
};

/**
 * A chave do objeto.
 *
 * Clínica, registro, momento e um identificador opaco. **Nenhum nome de
 * pessoa**: chave de objeto aparece em log de acesso, em URL e em mensagem de
 * erro, e "maria-souza-antes.jpg" num log é um vazamento com data marcada.
 *
 * O momento entra na chave porque é o que o guarda-corpo precisa ler para
 * recusar foto de antes e depois em mensagem promocional — sem ter que abrir
 * o arquivo.
 */
export function chaveDaFoto(
	schemaDaClinica: string,
	recordId: string,
	momento: MomentoDaFoto,
	identificador: string,
	mime: string,
): string {
	const ext = EXTENSAO[mime.toLowerCase()] ?? "bin";
	return `${schemaDaClinica}/clinico/${recordId}/${momento}-${identificador}.${ext}`;
}

/** Lê o momento de volta a partir da chave, para quem só tem a chave em mãos. */
export function momentoDaChave(chave: string): MomentoDaFoto | null {
	const arquivo = chave.split("/").pop() ?? "";
	if (arquivo.startsWith("antes-")) return "antes";
	if (arquivo.startsWith("depois-")) return "depois";
	return null;
}
