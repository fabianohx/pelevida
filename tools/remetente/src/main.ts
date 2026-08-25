import {
	CATEGORIA_DA_ESPECIE,
	intervaloEntreEnvios,
	limiteDoDia,
	podeEnviar,
	precisaDeTemplate,
} from "@pelevia/core";
import { ChannelError, type MessagingChannel } from "@pelevia/ports";
import {
	canalConectado,
	clinicasParaVarrer,
	contabilizarEnvio,
	devolverAFila,
	estadoDoCanal,
	type MensagemNaFila,
	mensagensParaEnviar,
	registrarEnvio,
	suspenderCanal,
	withTenant,
} from "@pelevia/tenancy";

/**
 * O remetente: pega o que está na fila e manda.
 *
 * É o consumidor que faltava. `send_after` era obedecido por ninguém — a
 * mensagem ficava enfileirada para sempre, e o Radar era uma lista de intenções.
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
 * O canal, montado a partir do que a clínica conectou.
 *
 * Fica por escrever: os dois adaptadores existem (`whatsappCloud`,
 * `whatsappQr`), e o que falta entre eles e aqui é resolver a credencial de
 * `channels.credentials` pelo gerenciador de segredo, como `motorDaClinica` faz
 * para o modelo. Deixar explícito e vazio é mais honesto que um `TODO` no meio
 * de uma função de cem linhas — e enquanto isto devolve `null`, o processo roda
 * em ensaio e não manda nada.
 */
async function canalDaClinica(_tenantId: string): Promise<MessagingChannel | null> {
	return null;
}

interface Contagem {
	enviadas: number;
	ensaiadas: number;
	recusadas: number;
}

async function umaClinica(tenantId: string): Promise<Contagem> {
	const c: Contagem = { enviadas: 0, ensaiadas: 0, recusadas: 0 };

	const canal = await withTenant(tenantId, (tx) => canalConectado(tx));
	if (canal === null) return c;

	const estado = await withTenant(tenantId, (tx) => estadoDoCanal(tx, canal.id));
	if (estado === null) return c;

	/**
	 * A rampa é conferida **antes** de ler a fila, e o que sobra do dia é o
	 * tamanho do lote. Ler primeiro e cortar depois faria a consulta trazer
	 * duzentas linhas para mandar dez.
	 */
	const veredicto = podeEnviar(estado);
	if (!veredicto.pode) {
		console.log(`[remetente] ${tenantId}: ${veredicto.mensagem}`);
		return c;
	}

	const cabem = Math.min(LOTE, veredicto.restamHoje);
	const fila = await withTenant(tenantId, (tx) => mensagensParaEnviar(tx, new Date(), cabem));
	if (fila.length === 0) return c;

	console.log(
		`[remetente] ${tenantId}: ${fila.length} na fila, ` +
			`${veredicto.restamHoje} cabem hoje (dia ${estado.diasDeVida}, teto ${limiteDoDia(estado.diasDeVida)})`,
	);

	const provedor = ENVIO_REAL ? await canalDaClinica(tenantId) : null;

	for (const m of fila) {
		if (!ENVIO_REAL || provedor === null) {
			console.log(`[remetente] ensaio · ${m.telefone} · ${m.corpo.slice(0, 60)}…`);
			c.ensaiadas++;
			continue;
		}

		const enviou = await mandarUma(tenantId, canal.id, provedor, m);
		if (enviou) c.enviadas++;
		else c.recusadas++;

		/**
		 * O intervalo é **sorteado**, e o sorteio acontece aqui e não no
		 * adaptador: cadência exata é a assinatura mais óbvia de um robô, e é o
		 * que os detectores da Meta procuram.
		 */
		await new Promise((r) => setTimeout(r, intervaloEntreEnvios(Math.random())));
	}

	return c;
}

/**
 * Uma mensagem, e o que fazer quando o canal recusa.
 *
 * `true` quando saiu. `false` quando o canal recusou — e a diferença entre as
 * recusas é o que decide o destino da linha: erro temporário deixa na fila para
 * a próxima rodada, erro definitivo tira, e banimento suspende o canal inteiro
 * antes que a próxima mensagem piore o problema.
 */
async function mandarUma(
	tenantId: string,
	canalId: string,
	canal: MessagingChannel,
	m: MensagemNaFila,
): Promise<boolean> {
	try {
		/**
		 * Fora da janela de 24h a Meta exige template. Aqui o template ainda não
		 * é montado — sai `null`, o adaptador oficial recusa com
		 * `template_nao_aprovado`, e a mensagem é tirada da fila com o motivo na
		 * tela. É melhor que mandar texto livre e a conta ser suspensa.
		 */
		const comTemplate = precisaDeTemplate(m.horasDesdeAResposta);

		const r = await canal.enviar({
			para: m.telefone,
			corpo: m.corpo,
			template: null,
			referencia: m.id,
		});

		await withTenant(tenantId, async (tx) => {
			await registrarEnvio(tx, m.id, r.providerId);
			await contabilizarEnvio(tx, canalId);
		});

		console.log(
			`[remetente] enviada · ${m.telefone} · ${CATEGORIA_DA_ESPECIE[m.especie]}` +
				(comTemplate ? " · fora da janela" : ""),
		);
		return true;
	} catch (e) {
		if (!(e instanceof ChannelError)) throw e;

		if (e.motivo === "banido" || e.motivo === "canal_suspenso") {
			await withTenant(tenantId, (tx) =>
				suspenderCanal(tx, canalId, e.message, e.motivo === "banido"),
			);
			console.error(`[remetente] ${tenantId}: canal suspenso — ${e.message}`);
			return false;
		}

		if (e.temporario) {
			console.warn(`[remetente] adiada · ${m.telefone} · ${e.motivo}`);
			return false;
		}

		await withTenant(tenantId, (tx) => devolverAFila(tx, m.id, e.message));
		console.warn(`[remetente] fora da fila · ${m.telefone} · ${e.motivo}`);
		return false;
	}
}

async function umaRodada(): Promise<void> {
	for (const c of await clinicasParaVarrer()) {
		try {
			const r = await umaClinica(c.tenantId);
			if (r.enviadas + r.ensaiadas + r.recusadas > 0) {
				console.log(
					`[remetente] ${c.tenantId}: ${r.enviadas} enviadas, ` +
						`${r.ensaiadas} em ensaio, ${r.recusadas} recusadas`,
				);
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
