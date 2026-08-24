import { type Kysely, sql } from "kysely";

/**
 * A chave-mestra do piloto automático.
 *
 * `ConfiguracaoDeAutonomia` sempre teve dois níveis: a autonomia por espécie,
 * que mora em `message_types`, e **uma chave-mestra da clínica**, que nunca
 * teve onde morar. Enquanto ninguém montava a configuração a partir do banco a
 * falta não aparecia; a varredura noturna, que monta, não tem de onde ler.
 *
 * Ela nasce **desligada**, e é o único valor com que uma clínica nova pode
 * nascer: piloto ligado por padrão seria a plataforma decidindo mandar mensagem
 * em nome de alguém que ainda não olhou nenhuma.
 *
 * Linha única, garantida pelo `check` sobre a chave primária. É o padrão de
 * singleton em Postgres e evita a pergunta "qual das duas linhas vale" no dia
 * em que um `insert` sem `on conflict` escapar.
 *
 * **A migração não insere a linha.** Tabela vazia significa desligado, que é o
 * mesmo que a linha padrão diria — e um schema recém-provisionado precisa
 * nascer sem dado nenhum, senão restaurar um export dentro dele esbarra na
 * linha que a plataforma semeou. Quem liga o piloto grava com `on conflict do
 * update`; é o único caminho de escrita e ele cria a linha na primeira vez.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable("engine_settings")
		.addColumn("id", "boolean", (c) => c.primaryKey().defaultTo(true))
		.addColumn("autopilot_on", "boolean", (c) => c.notNull().defaultTo(false))
		.addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
		.addCheckConstraint("engine_settings_linha_unica", sql`id`)
		.execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable("engine_settings").execute();
}
