/**
 * Onde a foto mora.
 *
 * Fora do Postgres, sempre. Foto de antes e depois é o objeto mais pesado e
 * mais numeroso do sistema, e guardar binário em linha de banco transforma
 * todo backup, toda réplica e toda migração num problema de gigabytes.
 *
 * A chave do objeto **nunca carrega nome de cliente**. Chave vaza: aparece em
 * log de acesso, em URL, em mensagem de erro. O que ela pode dizer é a clínica
 * e o registro; quem é a pessoa fica no banco, atrás do isolamento.
 */

export interface ObjetoGravado {
	chave: string;
	bytes: number;
	/** SHA-256 do que foi de fato escrito, para conferir depois. */
	hash: Buffer;
}

export interface ObjectStore {
	gravar(chave: string, conteudo: Uint8Array, mime: string): Promise<ObjetoGravado>;
	/**
	 * URL temporária para exibir. Temporária de propósito: link permanente de
	 * foto clínica é um vazamento esperando a hora certa.
	 */
	urlTemporaria(chave: string, segundos: number): Promise<string>;
	ler(chave: string): Promise<Uint8Array | null>;
}

export type MotivoDeFalhaDeArmazenamento = "objeto_ausente" | "indisponivel" | "chave_invalida";

export class StorageError extends Error {
	constructor(
		readonly motivo: MotivoDeFalhaDeArmazenamento,
		mensagem?: string,
	) {
		super(mensagem ?? motivo);
		this.name = "StorageError";
	}
}
