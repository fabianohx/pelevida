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

	/**
	 * O catálogo de motores de IA, inteiro — não só o padrão da vez.
	 *
	 * Os dois formatos entram porque os dois adaptadores existem, e porque é o
	 * `kind` que decide qual sai de `llmDoMotor`: catálogo de uma linha só nunca
	 * exercita esse desvio. Quem escolhe o padrão é `LLM_ENGINE_PADRAO`.
	 *
	 * A clínica de desenvolvimento fica com `llm_engine_id` **nulo** de
	 * propósito: nulo é o caminho que quase toda clínica percorre em produção, e
	 * é o que queremos exercitando todo dia. Clínica com motor fixo é exceção, e
	 * exceção não é o que o seed deve ensaiar.
	 */
	await control
		.insertInto("llm_engines")
		.values([
			{
				id: "openai-mini",
				kind: "openai",
				model: "gpt-5.4-mini",
				/** Nulo usa `https://api.openai.com/v1`. Preenchido aponta para GLM, Kimi ou local. */
				base_url: null,
				secret_ref: "openai",
				// Dólares por milhão, da tabela de contexto curto em
				// developers.openai.com/api/docs/pricing, lida em 2026-08-27.
				price_in: "0.375",
				price_out: "2.25",
				price_cache_read: "0.0375",
				/** Este formato não cobra para gravar cache. Zero é o número, não a ausência dele. */
				price_cache_write: "0",
			},
			/**
			 * Foi o motor de conversa até 2026-08-27, quando `LLM_ENGINE_ATENDIMENTO`
			 * passou a apontar para o `openai-luna`. Fica no catálogo porque é
			 * contra ele que a troca foi medida, e é contra ele que a próxima será.
			 *
			 * Existe porque o atendimento não faz o que o motor noturno faz. O
			 * gestor lê uma fila e escreve um veredicto; o atendimento conversa em
			 * português com a cliente, e é ali que a diferença entre um modelo
			 * barato e um bom aparece na primeira frase.
			 *
			 * Mesma chave da OpenAI do `openai-mini`, de propósito: trocar o
			 * modelo do atendimento não deve depender de uma conta nova.
			 */
			{
				id: "openai-full",
				kind: "openai",
				model: "gpt-5.4",
				base_url: null,
				secret_ref: "openai",
				/**
				 * Lidos da tabela do fornecedor em 2026-08-27, coluna de **contexto
				 * curto** — é onde o atendimento vive, com prompt de ~1.100 tokens.
				 *
				 * Os quatro números anteriores eram estimativa, e erravam para cima
				 * por um fator de três. Enquanto ninguém conferiu, todo relatório de
				 * custo mentiu na mesma direção: a conversa parecia três vezes mais
				 * cara do que é, que é a direção que faz alguém trocar por um modelo
				 * pior sem precisar.
				 */
				price_in: "1.25",
				price_out: "7.50",
				price_cache_read: "0.13",
				price_cache_write: "0",
			},
			/**
			 * A família 5.6, lançada em julho de 2026: **sol** no topo, **terra** no
			 * meio, **luna** embaixo. Entram no catálogo para poderem ser comparadas
			 * — `tools/comparar` só compara o que está cadastrado.
			 *
			 * A novidade que interessa a este produto não é o preço do luna, é o
			 * `price_cache_write` deixar de ser zero. Nos modelos 5.4 gravar cache
			 * era de graça; aqui gravar custa 1,25× a entrada, e um prefixo estável
			 * que **muda** passa a ser pago duas vezes. A ordem dos blocos em
			 * `corpus/assemble.ts` sempre importou pelo desconto de leitura; com
			 * estes, errá-la passa a ter multa.
			 */
			{
				id: "openai-luna",
				kind: "openai",
				model: "gpt-5.6-luna",
				base_url: null,
				secret_ref: "openai",
				price_in: "0.10",
				price_out: "0.60",
				price_cache_read: "0.01",
				price_cache_write: "0.125",
			},
			{
				id: "openai-terra",
				kind: "openai",
				model: "gpt-5.6-terra",
				base_url: null,
				secret_ref: "openai",
				price_in: "1.00",
				price_out: "6.00",
				price_cache_read: "0.10",
				price_cache_write: "1.25",
			},
			{
				id: "openai-sol",
				kind: "openai",
				model: "gpt-5.6-sol",
				base_url: null,
				secret_ref: "openai",
				price_in: "2.00",
				price_out: "10.00",
				price_cache_read: "0.20",
				price_cache_write: "2.50",
			},
			{
				id: "anthropic-haiku",
				kind: "anthropic",
				model: "claude-haiku-4-5",
				base_url: null,
				secret_ref: "anthropic",
				// Dólares por milhão. Confira em platform.claude.com antes de faturar por isto.
				price_in: "1.00",
				price_out: "5.00",
				price_cache_read: "0.10",
				price_cache_write: "1.25",
			},
		])
		.onConflict((oc) => oc.column("id").doNothing())
		.execute();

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
