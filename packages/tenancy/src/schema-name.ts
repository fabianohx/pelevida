/**
 * O nome do schema é interpolado como identificador em
 * `SET LOCAL search_path`, que não aceita parâmetro. Tudo neste arquivo existe
 * por causa disso.
 */

export type SchemaName = string & { readonly __brand: "SchemaName" };

/**
 * `clinic_` + 6 hex minúsculos. Nada mais, nunca.
 *
 * `\n` está fora de propósito: em JavaScript, `$` sem a flag `m` já casa só no
 * fim da string, mas escrever `[a-f0-9]{6}` sem âncora explícita é o tipo de
 * detalhe que um refactor perde. A restrição `check` no banco repete esta
 * checagem — as duas existem porque a do código pode ser esquecida num caminho
 * novo, e a do banco não.
 */
const PADRAO = /^clinic_[0-9a-f]{6}$/;

export class InvalidSchemaNameError extends Error {
	constructor(recebido: string) {
		super(
			`Nome de schema inválido: ${JSON.stringify(recebido)}. ` +
				"Só `clinic_` seguido de 6 hex minúsculos. Nunca um nome digitado, " +
				"nunca o nome da clínica.",
		);
		this.name = "InvalidSchemaNameError";
	}
}

export function isValidSchemaName(s: string): s is SchemaName {
	return PADRAO.test(s);
}

export function assertValidSchemaName(s: string): asserts s is SchemaName {
	if (!isValidSchemaName(s)) throw new InvalidSchemaNameError(s);
}

/**
 * Deriva o nome do schema do UUID da clínica.
 *
 * Nunca do nome dela: nome muda, e uma renomeação não pode implicar mover dado.
 * Colisão é possível (6 hex = 16 milhões) e é resolvida no provisionamento,
 * tentando o próximo trecho do UUID — dentro do datasource alvo, que é onde a
 * unicidade importa.
 */
export function schemaNameFor(tenantUuid: string, tentativa = 0): SchemaName {
	const hex = tenantUuid.replace(/-/g, "").toLowerCase();
	const inicio = tentativa * 6;
	const trecho = hex.slice(inicio, inicio + 6);

	if (trecho.length < 6) {
		throw new Error(
			`UUID ${tenantUuid} não tem trecho para a tentativa ${tentativa}. ` +
				"Cinco colisões seguidas no mesmo datasource não é azar, é bug em outro lugar.",
		);
	}

	const nome = `clinic_${trecho}`;
	assertValidSchemaName(nome);
	return nome;
}
