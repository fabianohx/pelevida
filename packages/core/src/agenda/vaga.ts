import type { Clock } from "@pelevia/ports";
import {
	type EntradaDaEspera,
	planejarAvisos,
	type ResultadoDaConfirmacao,
	responderConfirmacao,
	type VagaAberta,
} from "./waitlist";

/**
 * O que acontece no instante do cancelamento.
 *
 * O critério é de relógio, não de funcionalidade: **o aviso sai em segundos**.
 * Uma vaga das 14h descoberta pela varredura das 3h da manhã não é uma vaga, é
 * um relatório sobre uma vaga perdida. Por isso este caminho é chamado pelo
 * próprio cancelamento, na mesma requisição.
 *
 * O envio, porém, acontece **depois do commit**. Mandar WhatsApp de dentro da
 * transação significa que um rollback deixa dez pessoas convidadas para um
 * horário que voltou a estar ocupado — e mensagem enviada não tem rollback.
 * Por isso esta função persiste e devolve rascunhos; quem chama envia depois.
 */

export interface AvisoDeVaga {
	entradaId: string;
	clientId: string;
	nome: string;
	texto: string;
}

export interface VagaRegistrada extends VagaAberta {
	/** A vaga no banco. É contra este id que a confirmação corre. */
	offerId: string;
}

export interface PortasDaVaga {
	/** A fila ativa, com os números de resposta já agregados. */
	lerFila(): Promise<EntradaDaEspera[]>;
	/** Grava a vaga e devolve o id. */
	abrirVaga(vaga: VagaAberta, appointmentId: string | null): Promise<string>;
	/** Grava quem foi avisada. Devolve só quem ainda não tinha aviso desta vaga. */
	registrarAvisos(offerId: string, entradaIds: readonly string[]): Promise<string[]>;
}

export interface ResultadoDoAviso {
	offerId: string;
	/** Para enviar **depois do commit**. */
	avisos: AvisoDeVaga[];
}

/**
 * Abre a vaga, escolhe quem avisar e devolve as mensagens prontas.
 *
 * Fila vazia ainda abre a vaga: o horário livre é um fato, e alguém pode
 * entrar na lista cinco minutos depois.
 */
export async function avisarSobreVaga(
	vaga: VagaAberta,
	appointmentId: string | null,
	portas: PortasDaVaga,
): Promise<ResultadoDoAviso> {
	const offerId = await portas.abrirVaga(vaga, appointmentId);
	const fila = await portas.lerFila();
	const plano = planejarAvisos(fila, vaga);
	if (plano.avisar.length === 0) return { offerId, avisos: [] };

	const gravadas = new Set(
		await portas.registrarAvisos(
			offerId,
			plano.avisar.map((e) => e.id),
		),
	);

	return {
		offerId,
		avisos: plano.avisar
			.filter((e) => gravadas.has(e.id))
			.map((e) => ({
				entradaId: e.id,
				clientId: e.clientId,
				nome: e.nome,
				texto: textoDoAviso(e.nome, vaga),
			})),
	};
}

/**
 * O texto do convite.
 *
 * Diz o horário e pede resposta. **Não diz que vagou porque alguém cancelou** —
 * quem cancelou tem direito de que isso não seja anunciado, e a informação não
 * ajuda em nada quem está sendo convidada.
 */
export function textoDoAviso(nome: string, vaga: VagaAberta, tz = "America/Sao_Paulo"): string {
	const quando = new Intl.DateTimeFormat("pt-BR", {
		weekday: "long",
		day: "2-digit",
		month: "long",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: tz,
	}).format(vaga.startsAt);

	const primeiro = nome.trim().split(/\s+/)[0] || nome.trim();
	return (
		`Oi, ${primeiro}! Abriu um horário ${quando}. ` +
		"Quer esse? Responda que já garanto para você — quem confirmar primeiro fica com ele."
	);
}

// ── a confirmação ─────────────────────────────────────────────────────

export interface PortasDaConfirmacao {
	/**
	 * A tentativa atômica. Devolve quem está com a vaga **depois** da tentativa
	 * — que pode ser outra pessoa. É uma linha de SQL, e é ela que decide.
	 */
	tentarTomar(offerId: string, entradaId: string): Promise<{ confirmadaPor: string | null }>;
	/** Marca a resposta, que é o que alimenta a ordem da fila na próxima vez. */
	registrarResposta(offerId: string, entradaId: string, quando: Date): Promise<void>;
}

export async function confirmarVaga(
	offerId: string,
	entradaId: string,
	portas: PortasDaConfirmacao,
	clock: Clock,
): Promise<ResultadoDaConfirmacao> {
	/**
	 * A resposta é registrada mesmo quando a pessoa perde a vaga. Ela
	 * respondeu — e é exatamente esse dado que a coloca antes na próxima vez.
	 * Contar só as vitórias faria a fila medir sorte, não rapidez.
	 */
	await portas.registrarResposta(offerId, entradaId, clock.now());
	const estado = await portas.tentarTomar(offerId, entradaId);
	return responderConfirmacao(estado, entradaId);
}
