import { discoLocal } from "@pelevia/adapters";
import type { ObjectStore } from "@pelevia/ports";

/**
 * Onde as fotos são gravadas.
 *
 * Disco por enquanto, porque o critério da tarefa é testar a câmera **nos
 * aparelhos da clínica** e isso não espera contrato de S3. Trocar por nuvem é
 * trocar esta função; nenhuma tela muda.
 */
let instancia: ObjectStore | null = null;

export function arquivos(): ObjectStore {
	if (!instancia) {
		instancia = discoLocal({
			raiz: process.env.STORAGE_DIR ?? ".arquivos",
			baseUrl: "/arquivo",
		});
	}
	return instancia;
}
