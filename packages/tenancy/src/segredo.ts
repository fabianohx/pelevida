import { SecretNotFoundError } from "./errors";

/**
 * Como uma referência de segredo vira o segredo.
 *
 * Mora sozinho aqui porque tem dois leitores: o pool de banco
 * (`datasources.secret_ref`) e o motor de IA (`llm_engines.secret_ref`). Duas
 * cópias da mesma convenção divergem, e a que diverge é sempre a que ninguém
 * está lendo.
 */

export type SecretResolver = (secretRef: string) => Promise<string> | string;

/**
 * O segredo nunca sai do Postgres — a coluna guarda só a chave.
 *
 * O padrão lê do ambiente para desenvolvimento e CI; em produção isto aponta
 * para o gerenciador de segredo.
 */
export const resolverSegredo: SecretResolver = (ref) => {
	const chave = `PELEVIA_SECRET_${ref.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;
	const valor = process.env[chave];
	if (!valor) throw new SecretNotFoundError(ref);
	return valor;
};
