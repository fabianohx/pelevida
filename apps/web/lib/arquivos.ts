import { discoLocal } from "@pelevia/adapters";
import type { ObjectStore } from "@pelevia/ports";

/**
 * Onde o que a clínica sobe é gravado.
 *
 * Disco por enquanto, igual ao `apps/pro`: o critério é a clínica-piloto
 * conseguir subir um PDF hoje, e isso não espera contrato de S3. Trocar por
 * nuvem é trocar esta função; nenhuma tela muda.
 *
 * Não serve para produção multi-instância — disco local não replica.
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
