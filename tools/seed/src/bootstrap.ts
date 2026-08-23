import { assertNomeDeBanco, ensureDatabase } from "@pelevia/tenancy";

/**
 * Cria os bancos de desenvolvimento, se não existirem.
 *
 * `pnpm db:down` apaga o volume junto com os bancos, e refazer isso à mão toda
 * vez é como alguém acaba apontando o desenvolvimento para o banco dos testes —
 * que é derrubado por `drop schema public cascade` no meio de uma sessão.
 */

const BANCOS = ["pelevia_control_dev", "pelevia_shard_dev"] as const;

const url = process.env.CONTROL_DATABASE_URL;
if (!url) throw new Error("CONTROL_DATABASE_URL não definida.");

for (const nome of BANCOS) {
	assertNomeDeBanco(nome);
	const criado = await ensureDatabase(url, nome);
	console.log(`${nome}  ${criado ? "criado" : "já existe"}`);
}
