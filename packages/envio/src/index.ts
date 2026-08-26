import { CATEGORIA_DA_ESPECIE, limiteDoDia, podeEnviar, precisaDeTemplate } from "@pelevia/core";
import { ChannelError, type MessagingChannel } from "@pelevia/ports";
import {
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
 * A drenagem da fila, uma clínica por vez.
 *
 * Isto morava dentro de `tools/remetente`, e ficar lá deixava o canal por QR
 * sem consumidor nenhum: o remetente lê a fila no processo dele, e o socket do
 * QR vive em `tools/qr-worker`, que é outro processo. Um não alcança o outro, e
 * a fila de uma clínica de QR ficava cheia para sempre.
 *
 * Copiar o laço para o outro processo seria a saída óbvia e a errada — as duas
 * cópias divergiriam, e a que divergisse seria a que deixa de conferir a rampa.
 * Então o laço é um só, e cada processo traz o canal que ele sabe construir:
 *
 * - `tools/remetente` monta o canal oficial (HTTP, sem estado) a cada rodada
 * - `tools/qr-worker` já tem o socket aberto e passa o canal dele
 *
 * ## O ritmo não está aqui
 *
 * Nenhum `sleep` entre mensagens. O intervalo sorteado é do adaptador de QR,
 * que é quem tem o número em risco, e ele dorme sozinho em `enviar`. Dormir
 * aqui **também** dobraria o intervalo do canal que menos pode se dar ao luxo
 * de demorar; o canal oficial não tem rampa nem ritmo, porque o controle de
 * volume é da Meta.
 */

export interface Contagem {
	enviadas: number;
	/** Em ensaio: o que teria saído. */
	ensaiadas: number;
	recusadas: number;
}

export interface PedidoDeDrenagem {
	tenantId: string;
	canalId: string;
	/**
	 * O canal, ou `null` para ensaio.
	 *
	 * Em ensaio o laço faz **tudo** menos entregar: lê o estado, confere a
	 * rampa, lê a fila e escreve no registro o que sairia. É de propósito — um
	 * ensaio que não exercita a leitura não ensaia nada, e é justamente na
	 * leitura que os erros deste projeto apareceram.
	 */
	canal: MessagingChannel | null;
	/** Quantas por rodada, no máximo. */
	lote: number;
	registrar: (linha: string) => void;
	agora?: () => Date;
}

export async function drenarFila(p: PedidoDeDrenagem): Promise<Contagem> {
	const c: Contagem = { enviadas: 0, ensaiadas: 0, recusadas: 0 };
	const agora = p.agora ?? (() => new Date());

	const estado = await withTenant(p.tenantId, (tx) => estadoDoCanal(tx, p.canalId));
	if (estado === null) return c;

	/**
	 * A rampa é conferida **antes** de ler a fila, e o que sobra do dia é o
	 * tamanho do lote. Ler primeiro e cortar depois faria a consulta trazer
	 * duzentas linhas para mandar dez.
	 */
	const veredicto = podeEnviar(estado);
	if (!veredicto.pode) {
		p.registrar(veredicto.mensagem);
		return c;
	}

	const cabem = Math.min(p.lote, veredicto.restamHoje);
	const fila = await withTenant(p.tenantId, (tx) => mensagensParaEnviar(tx, agora(), cabem));
	if (fila.length === 0) return c;

	p.registrar(
		`${fila.length} na fila, ${veredicto.restamHoje} cabem hoje ` +
			`(dia ${estado.diasDeVida + 1}, teto ${limiteDoDia(estado.diasDeVida)})`,
	);

	for (const m of fila) {
		if (p.canal === null) {
			p.registrar(`ensaio · ${m.telefone} · ${m.corpo.slice(0, 60)}…`);
			c.ensaiadas++;
			continue;
		}

		const enviou = await mandarUma(p, p.canal, m);
		if (enviou) c.enviadas++;
		else c.recusadas++;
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
	p: PedidoDeDrenagem,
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

		await withTenant(p.tenantId, async (tx) => {
			await registrarEnvio(tx, m.id, r.providerId);
			await contabilizarEnvio(tx, p.canalId);
		});

		p.registrar(
			`enviada · ${m.telefone} · ${CATEGORIA_DA_ESPECIE[m.especie]}` +
				(comTemplate ? " · fora da janela" : ""),
		);
		return true;
	} catch (e) {
		if (!(e instanceof ChannelError)) throw e;

		if (e.motivo === "banido" || e.motivo === "canal_suspenso") {
			await withTenant(p.tenantId, (tx) =>
				suspenderCanal(tx, p.canalId, e.message, e.motivo === "banido"),
			);
			p.registrar(`canal suspenso — ${e.message}`);
			return false;
		}

		if (e.temporario) {
			p.registrar(`adiada · ${m.telefone} · ${e.motivo}`);
			return false;
		}

		await withTenant(p.tenantId, (tx) => devolverAFila(tx, m.id, e.message));
		p.registrar(`fora da fila · ${m.telefone} · ${e.motivo}`);
		return false;
	}
}
