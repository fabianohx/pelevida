import { drenarFila } from "@pelevia/envio";
import type { MessagingChannel } from "@pelevia/ports";
import { canalConectado, clinicasParaVarrer, withTenant } from "@pelevia/tenancy";

/**
 * O remetente do canal **oficial**: pega o que está na fila e manda.
 *
 * É o consumidor que faltava. `send_after` era obedecido por ninguém — a
 * mensagem ficava enfileirada para sempre, e o Radar era uma lista de intenções.
 *
 * O laço em si mora em `@pelevia/envio`, e é o mesmo que `tools/qr-worker` usa.
 * Aqui fica o que é específico deste processo: percorrer as clínicas e montar o
 * canal oficial de cada uma.
 *
 * ## Por que ele pula as clínicas de QR
 *
 * O canal oficial é HTTP e sem estado: dá para montar um a cada rodada, em
 * qualquer processo. O de QR é um socket vivo, aberto por
 * `tools/qr-worker` — e este processo não tem como alcançá-lo. Tentar seria
 * pior que pular: a fila seria lida, o canal não existiria, e nada sairia sem
 * ninguém entender por quê.
 *
 * ## O interruptor
 *
 * **Sem `PELEVIA_ENVIO_REAL=sim`, nada sai.** O processo lê a fila, aplica todas
 * as regras e escreve no log o que teria mandado — e não toca no canal.
 *
 * Não é excesso de zelo: a base de desenvolvimento desta máquina tem mil
 * trezentos e setenta e oito telefones de pessoas de verdade, importados do
 * Belle. Um `pnpm --filter @pelevia/remetente start` distraído, com um canal
 * conectado por engano, manda WhatsApp para todas elas. Não existe desfazer
 * para isso, e nenhuma linha de log conserta.
 *
 * O interruptor é uma variável de ambiente e não uma configuração de clínica de
 * propósito: quem opera o processo é quem decide, e a decisão fica no lugar
 * onde o processo sobe.
 *
 * Como subir:
 *
 *     set -a; . ./.env.dev; set +a
 *     pnpm --filter @pelevia/remetente start          # ensaio: escreve o que faria
 *     PELEVIA_ENVIO_REAL=sim pnpm ... start           # manda de verdade
 */

const INTERVALO_MS = Number(process.env.REMETENTE_INTERVALO_MS ?? 15_000);

/** Quantas por clínica por rodada. Baixo: o ritmo entre mensagens é o que protege o número. */
const LOTE = Number(process.env.REMETENTE_LOTE ?? 20);

const ENVIO_REAL = process.env.PELEVIA_ENVIO_REAL === "sim";

/**
 * O canal oficial, montado a partir do que a clínica conectou.
 *
 * Fica por escrever: o adaptador existe (`whatsappCloud`), e o que falta entre
 * ele e aqui é resolver a credencial de `channels.credentials` pelo gerenciador
 * de segredo, como `motorDaClinica` faz para o modelo. Deixar explícito e vazio
 * é mais honesto que um `TODO` no meio de uma função de cem linhas — e enquanto
 * isto devolve `null`, o processo roda em ensaio e não manda nada.
 */
async function canalOficialDaClinica(_tenantId: string): Promise<MessagingChannel | null> {
	return null;
}

async function umaRodada(): Promise<void> {
	for (const c of await clinicasParaVarrer()) {
		try {
			const canal = await withTenant(c.tenantId, (tx) => canalConectado(tx));
			if (canal === null) continue;

			if (canal.especie === "whatsapp_qr") {
				/**
				 * Silencioso de propósito: uma linha por clínica de QR a cada quinze
				 * segundos encheria o log de um aviso que nunca muda.
				 */
				continue;
			}

			const registrar = (linha: string) => console.log(`[remetente] ${c.tenantId}: ${linha}`);
			const r = await drenarFila({
				tenantId: c.tenantId,
				canalId: canal.id,
				canal: ENVIO_REAL ? await canalOficialDaClinica(c.tenantId) : null,
				lote: LOTE,
				registrar,
			});

			if (r.enviadas + r.ensaiadas + r.recusadas > 0) {
				registrar(`${r.enviadas} enviadas, ${r.ensaiadas} em ensaio, ${r.recusadas} recusadas`);
			}
		} catch (e) {
			/** Uma clínica fora não derruba as outras. Mesmo motivo do worker do acervo. */
			console.error(`[remetente] ${c.tenantId} falhou:`, e instanceof Error ? e.message : e);
		}
	}
}

async function principal(): Promise<void> {
	console.log(
		ENVIO_REAL
			? "[remetente] ENVIO REAL LIGADO — mensagens vão sair para telefones de verdade"
			: "[remetente] ensaio: nada sai. Ligue com PELEVIA_ENVIO_REAL=sim",
	);

	for (;;) {
		try {
			await umaRodada();
		} catch (e) {
			console.error("[remetente] rodada falhou:", e instanceof Error ? e.message : e);
		}
		await new Promise((r) => setTimeout(r, INTERVALO_MS));
	}
}

principal().catch((e) => {
	console.error("[remetente] caiu:", e);
	process.exit(1);
});
