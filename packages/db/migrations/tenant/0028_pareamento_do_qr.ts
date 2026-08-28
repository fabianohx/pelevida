import type { Kysely } from "kysely";

/**
 * O QR Code que a clínica precisa ler — e onde ele espera por ela.
 *
 * O canal por QR se conecta escaneando um código com o celular. Quem gera esse
 * código é a biblioteca, dentro de `tools/qr-worker`; quem precisa vê-lo é a
 * dona da clínica, na tela `/secretaria-virtual/whatsapp`. Os dois estão em processos diferentes, e
 * o único lugar em que eles se encontram é aqui.
 *
 * **O código é secreto e curto de vida.** Quem escaneia entra na conta de
 * WhatsApp da clínica. Ele vive vinte segundos — a biblioteca gera outro logo
 * em seguida — e `pairing_expires_at` existe para a tela não mostrar um código
 * morto e a dona ficar apontando o celular para nada. Ele mora no schema da
 * clínica, atrás de `clinic.settings`, e é apagado no instante em que a conexão
 * abre.
 *
 * Tudo aditivo e nulo: nenhuma linha existente precisa ser preenchida e nenhuma
 * restrição nova é imposta, então a regra 8 não pede o ciclo de três releases.
 */

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function up(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("channels").addColumn("pairing_code", "text").execute();
	await db.schema.alterTable("channels").addColumn("pairing_expires_at", "timestamptz").execute();
}

// biome-ignore lint/suspicious/noExplicitAny: migração roda antes de existir tipo do schema
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable("channels").dropColumn("pairing_expires_at").execute();
	await db.schema.alterTable("channels").dropColumn("pairing_code").execute();
}
