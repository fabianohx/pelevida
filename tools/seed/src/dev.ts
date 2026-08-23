import { hashPassword } from "@pelevia/core";
import {
	closeControlDb,
	controlDb,
	ensureTemplate,
	migrateControlToLatest,
	poolFor,
	provisionTenant,
} from "@pelevia/tenancy";

/**
 * Ambiente de desenvolvimento do zero: banco de controle migrado, um shard
 * registrado, uma clínica provisionada e um usuário que consegue entrar.
 *
 * Idempotente: rodar de novo não duplica nada. Vale para desenvolvimento e para
 * o teste de ponta a ponta — não é caminho de produção, e a Task 47 (onboarding)
 * é quem resolve aquele.
 */

const SHARD = process.env.SEED_DATASOURCE ?? "shard-dev";
const SHARD_DB = process.env.SEED_SHARD_DB ?? "pelevia_shard_dev";
const EMAIL = process.env.SEED_EMAIL ?? "ludmilla@clinica.br";
const SENHA = process.env.SEED_PASSWORD ?? "pelevia-dev-2026";

async function main(): Promise<void> {
	const control = controlDb();

	const { aplicadas, erro } = await migrateControlToLatest(control);
	if (erro) throw erro;
	if (aplicadas.length) console.log(`controle: ${aplicadas.join(", ")}`);

	const url = new URL(process.env.CONTROL_DATABASE_URL as string);

	await control
		.insertInto("datasources")
		.values({
			id: SHARD,
			host: url.hostname,
			port: Number(url.port || 5432),
			database: SHARD_DB,
			secret_ref: "dev",
		})
		.onConflict((oc) => oc.column("id").doNothing())
		.execute();

	// `PELEVIA_SECRET_DEV` é o que o resolvedor padrão procura para `secret_ref = 'dev'`.
	process.env.PELEVIA_SECRET_DEV ??= `${url.username}:${url.password}`;

	const shard = await poolFor(SHARD);
	await ensureTemplate(shard);

	const jaTem = await control
		.selectFrom("tenants")
		.select("id")
		.where("name", "=", "Ludmilla Rabelo Estética")
		.executeTakeFirst();

	const tenantId =
		jaTem?.id ??
		(
			await provisionTenant({ name: "Ludmilla Rabelo Estética" }, SHARD, {
				control,
				shardFor: () => shard,
			})
		).tenantId;

	const hash = await hashPassword(SENHA);
	const user = await control
		.insertInto("users")
		.values({ email: EMAIL, name: "Ludmilla Rabelo", password_hash: hash })
		.onConflict((oc) => oc.column("email").doUpdateSet({ password_hash: hash }))
		.returning("id")
		.executeTakeFirstOrThrow();

	await control
		.insertInto("user_tenant_access")
		.values({ user_id: user.id, tenant_id: tenantId, role: "owner" })
		.onConflict((oc) => oc.columns(["user_id", "tenant_id"]).doUpdateSet({ role: "owner" }))
		.execute();

	console.log(`\nclínica  Ludmilla Rabelo Estética  (${SHARD})`);
	console.log(`entrar   ${EMAIL} / ${SENHA}`);
}

try {
	await main();
} finally {
	await closeControlDb();
}
