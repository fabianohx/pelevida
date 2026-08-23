/**
 * Espelhamento de agenda com um calendário externo.
 *
 * A interface é **deliberadamente assimétrica**, e a assimetria é a decisão de
 * produto: **atendimento sai, bloqueio entra.** Não existe `pullAppointments`.
 *
 * Um evento do Google chamado "almoço com a mãe" não tem cliente nem serviço, e
 * qualquer tentativa de inferir os dois de texto livre coloca uma paciente
 * fictícia numa agenda real. Ele entra como bloqueio de horário e nada mais.
 */

export interface CalendarLink {
	id: string;
	professionalId: string;
	externalCalendarId: string;
	/** Já decifrado por quem chama. A porta não sabe cifrar nem decifrar. */
	accessToken: string;
	syncToken: string | null;
}

/** O que espelhamos para fora. Sem prontuário, sem valor, sem observação. */
export interface EspelhoDeAtendimento {
	appointmentId: string;
	startsAt: Date;
	endsAt: Date;
	/** O que a cliente veria. Nunca o nome do procedimento sensível. */
	titulo: string;
	/** Nulo até o primeiro push bem-sucedido. */
	externalEventId: string | null;
}

/** O que entra: só horário ocupado. */
export interface BlocoExterno {
	externalEventId: string;
	startsAt: Date;
	endsAt: Date;
	/** Guardado para o próprio profissional. Nunca exportado, nunca ao modelo. */
	titulo: string | null;
	/** O evento foi apagado no Google. */
	cancelado: boolean;
}

export type MotivoDeFalhaDeCalendario =
	| "token_expirado"
	| "acesso_revogado"
	| "sync_token_invalido"
	| "limite_de_taxa"
	| "indisponivel";

export class CalendarError extends Error {
	constructor(
		readonly motivo: MotivoDeFalhaDeCalendario,
		mensagem: string,
	) {
		super(mensagem);
		this.name = "CalendarError";
	}
	/**
	 * Revogação e expiração são **estado**, não incidente.
	 *
	 * A pessoa pode desconectar o calendário dela a qualquer momento, e isso é
	 * um direito. Tratar como erro faria a execução noturna quebrar por causa de
	 * uma escolha legítima de alguém.
	 */
	get ehEstadoNormal(): boolean {
		return this.motivo === "token_expirado" || this.motivo === "acesso_revogado";
	}
}

export interface CalendarProvider {
	readonly provider: "google";

	/**
	 * Cria ou atualiza o evento espelhado. **Idempotente em
	 * `externalEventId`**: chamar duas vezes com o mesmo id produz uma
	 * atualização, nunca um segundo evento.
	 */
	upsert(link: CalendarLink, espelho: EspelhoDeAtendimento): Promise<{ externalEventId: string }>;

	/** Apagar o que já não existe é sucesso, não erro. */
	remove(link: CalendarLink, externalEventId: string): Promise<void>;

	/**
	 * Puxa incremental. Devolve **só bloqueios** — nunca algo que possa ser
	 * confundido com atendimento.
	 */
	pullBlocks(link: CalendarLink): Promise<{ blocos: BlocoExterno[]; syncToken: string }>;

	/** Renova o canal de push antes de expirar. Eles duram no máximo 7 dias. */
	watch(link: CalendarLink): Promise<{ channelId: string; expiresAt: Date }>;
}

/**
 * O escopo pedido no OAuth.
 *
 * `calendar.events` mexe em evento do calendário indicado. **Não** é
 * `calendar.readonly` nem `calendar`, que dariam leitura de tudo que a pessoa
 * tem — incluindo calendários que não têm nada a ver com a clínica.
 */
export const ESCOPO_GOOGLE = "https://www.googleapis.com/auth/calendar.events" as const;
