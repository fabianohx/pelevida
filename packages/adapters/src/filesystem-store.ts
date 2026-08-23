import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import type { ObjectStore, ObjetoGravado } from "@pelevia/ports";
import { StorageError } from "@pelevia/ports";

/**
 * Armazenamento em disco, para desenvolvimento e para a clínica-piloto.
 *
 * Existe porque o critério da Task 17 é testar a câmera **nos aparelhos da
 * clínica**, e isso não espera contrato de S3. O adaptador de nuvem entra no
 * deploy; a porta é a mesma, e nenhum código de aplicação muda.
 *
 * Não serve para produção multi-clínica: disco local não replica e não
 * sobrevive a instância nova.
 */

export interface OpcoesDoDisco {
	/** Diretório raiz. Tudo é gravado dentro dele, e nada fora. */
	raiz: string;
	/** Prefixo das URLs servidas pela aplicação. */
	baseUrl?: string;
}

export function discoLocal(opts: OpcoesDoDisco): ObjectStore {
	const raiz = resolve(opts.raiz);

	/**
	 * A chave vem de fora e não pode escapar da raiz.
	 *
	 * `../../etc/passwd` numa chave é o bug mais antigo do mundo, e o jeito de
	 * não tê-lo é resolver o caminho e conferir que ele continua dentro — não
	 * procurar `..` no texto, que perde `%2e%2e` e variantes.
	 */
	function caminhoDe(chave: string): string {
		if (chave.length === 0) throw new StorageError("chave_invalida", "chave vazia");
		const alvo = resolve(join(raiz, normalize(chave)));
		if (alvo !== raiz && !alvo.startsWith(raiz + sep)) {
			throw new StorageError("chave_invalida", "a chave sai do diretório de armazenamento");
		}
		return alvo;
	}

	return {
		async gravar(chave, conteudo, _mime): Promise<ObjetoGravado> {
			const caminho = caminhoDe(chave);
			await mkdir(dirname(caminho), { recursive: true });
			await writeFile(caminho, conteudo);
			return {
				chave,
				bytes: conteudo.byteLength,
				/** O hash é do que foi escrito, não do que se pretendia escrever. */
				hash: createHash("sha256").update(conteudo).digest(),
			};
		},

		async ler(chave) {
			try {
				return new Uint8Array(await readFile(caminhoDe(chave)));
			} catch (e) {
				if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
				throw e;
			}
		},

		/**
		 * Em disco não há assinatura: a aplicação serve o arquivo e é ela que
		 * confere a clínica. O parâmetro de validade é aceito e ignorado para
		 * a porta não mudar de forma quando o S3 entrar.
		 */
		async urlTemporaria(chave, _segundos) {
			caminhoDe(chave);
			return `${opts.baseUrl ?? "/arquivo"}/${chave}`;
		},
	};
}
