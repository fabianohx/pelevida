import {
	type BlocoExterno,
	CalendarError,
	type CalendarLink,
	type CalendarProvider,
} from "@pelevia/ports";

/**
 * Puxar do calendário externo — só bloqueio, nunca atendimento.
 *
 * A garantia mais importante deste arquivo é uma **ausência**: não existe aqui
 * nenhum caminho que crie cliente, agendamento ou atendimento. As portas que
 * ele recebe nem oferecem essas operações, então não é disciplina — é o tipo.
 * O modo de falha que isso previne é uma paciente fictícia numa agenda real.
 */

export type StatusDoVinculo = "connected" | "expired" | "revoked" | "error";

export interface PortasDoPull {
	calendario: CalendarProvider;
	/** Grava os bloqueios, idempotente por `externalEventId`. */
	salvarBlocos(linkId: string, blocos: readonly BlocoExterno[]): Promise<void>;
	/** Remove os que foram apagados no Google. */
	removerBlocos(linkId: string, externalEventIds: readonly string[]): Promise<void>;
	/** Grava o novo `syncToken` e a hora da sincronização. */
	registrarSync(linkId: string, syncToken: string, quando: Date): Promise<void>;
	/** Muda o estado do vínculo e a mensagem que a clínica vai ler. */
	registrarEstado(linkId: string, status: StatusDoVinculo, mensagem: string | null): Promise<void>;
}

export interface ResultadoDoPull {
	status: StatusDoVinculo;
	blocosGravados: number;
	blocosRemovidos: number;
	/** Recomeçou do zero porque o `syncToken` venceu. */
	recomecou: boolean;
	/** Em português de clínica. Vai para a tela de sincronização. */
	mensagem: string;
}

/**
 * Uma passada de sincronização.
 *
 * **Nunca lança.** A execução noturna varre a frota inteira; um profissional
 * que revogou o acesso não pode derrubar a sincronização dos outros. O que
 * seria exceção vira estado gravado e frase na tela.
 */
export async function puxarBloqueios(
	link: CalendarLink,
	portas: PortasDoPull,
	agora: Date,
): Promise<ResultadoDoPull> {
	let recomecou = false;
	let alvo = link;

	for (let tentativa = 0; tentativa < 2; tentativa++) {
		try {
			const { blocos, syncToken } = await portas.calendario.pullBlocks(alvo);

			const cancelados = blocos.filter((b) => b.cancelado);
			const vigentes = blocos.filter((b) => !b.cancelado);

			await portas.salvarBlocos(link.id, vigentes);
			if (cancelados.length > 0) {
				await portas.removerBlocos(
					link.id,
					cancelados.map((b) => b.externalEventId),
				);
			}
			await portas.registrarSync(link.id, syncToken, agora);
			await portas.registrarEstado(link.id, "connected", null);

			return {
				status: "connected",
				blocosGravados: vigentes.length,
				blocosRemovidos: cancelados.length,
				recomecou,
				mensagem: frasePositiva(vigentes.length, cancelados.length, recomecou),
			};
		} catch (e) {
			if (!(e instanceof CalendarError)) throw e;

			/**
			 * `syncToken` vencido não é falha: o Google avisa que a janela
			 * incremental passou e manda recomeçar. Uma tentativa só, para não
			 * virar laço no dia em que o token nunca é aceito.
			 */
			if (e.motivo === "sync_token_invalido" && tentativa === 0) {
				recomecou = true;
				alvo = { ...alvo, syncToken: null };
				continue;
			}

			const status = statusDe(e);
			const mensagem = fraseDeFalha(e);
			await portas.registrarEstado(link.id, status, mensagem);
			return { status, blocosGravados: 0, blocosRemovidos: 0, recomecou, mensagem };
		}
	}

	// Inalcançável: o laço só continua no caso de recomeço, que roda uma vez.
	return {
		status: "error",
		blocosGravados: 0,
		blocosRemovidos: 0,
		recomecou,
		mensagem: "A sincronização não terminou.",
	};
}

function statusDe(e: CalendarError): StatusDoVinculo {
	if (e.motivo === "token_expirado") return "expired";
	if (e.motivo === "acesso_revogado") return "revoked";
	return "error";
}

function fraseDeFalha(e: CalendarError): string {
	switch (e.motivo) {
		case "token_expirado":
			return "A conexão com o Google Agenda expirou. Reconecte para os bloqueios voltarem a entrar.";
		case "acesso_revogado":
			return "O acesso ao Google Agenda foi retirado. Nada foi perdido; reconecte quando quiser.";
		case "limite_de_taxa":
			return "O Google pediu para diminuir o ritmo. A próxima tentativa é automática.";
		default:
			return "O Google não respondeu agora. A próxima tentativa é automática.";
	}
}

function frasePositiva(gravados: number, removidos: number, recomecou: boolean): string {
	const partes: string[] = [];
	if (gravados > 0) partes.push(`${gravados} ${gravados === 1 ? "bloqueio" : "bloqueios"}`);
	if (removidos > 0) partes.push(`${removidos} ${removidos === 1 ? "removido" : "removidos"}`);
	const base = partes.length
		? `Sincronizado: ${partes.join(", ")}.`
		: "Sincronizado, sem novidade.";
	return recomecou ? `${base} A sincronização foi refeita do início.` : base;
}

// ── canal de push ─────────────────────────────────────────────────────

/** Renova com folga: o canal do Google dura no máximo 7 dias. */
export const FOLGA_DE_RENOVACAO_MS = 24 * 60 * 60 * 1000;

export type ModoDeSincronizacao = "push" | "polling";

/**
 * Se ainda dá para confiar no canal de push, ou se é hora de varrer.
 *
 * Canal vencido **não** significa parar: significa cair para polling. O modo
 * de falha que isto previne é o pior de todos numa integração — ficar em
 * silêncio achando que está sincronizado, enquanto os bloqueios param de
 * chegar e a agenda mostra livre um horário ocupado.
 */
export function modoDeSincronizacao(
	canalExpiraEm: Date | null,
	agora: Date,
): { modo: ModoDeSincronizacao; precisaRenovar: boolean } {
	if (!canalExpiraEm) return { modo: "polling", precisaRenovar: true };

	const restante = canalExpiraEm.getTime() - agora.getTime();
	if (restante <= 0) return { modo: "polling", precisaRenovar: true };
	if (restante <= FOLGA_DE_RENOVACAO_MS) return { modo: "push", precisaRenovar: true };
	return { modo: "push", precisaRenovar: false };
}
