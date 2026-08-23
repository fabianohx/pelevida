/**
 * A pré-condição de consentimento, escrita uma vez.
 *
 * O guarda-corpo completo é a Task 34, mas a **regra** de consentimento mora
 * aqui e agora, por um motivo prático: ela é lida pelo guarda-corpo, pelo
 * cadastro, pela tela de privacidade e pelo importador do Belle. Quatro
 * lugares. Escrita quatro vezes, ela diverge; escrita aqui, o guarda-corpo
 * apenas a consome.
 */

export interface EstadoDeContato {
	/** LGPD: a pessoa autorizou contato. Padrão é `false`, nunca `true`. */
	consentContact: boolean;
	/** Pedido de saída. Honrado para sempre; nada no produto volta isto a null. */
	optedOutAt: Date | null;
	/** Identificador apagado por pedido de exclusão. */
	anonymizedAt: Date | null;
	/** Sem número, não há canal — e isto não é bloqueio, é ausência. */
	phoneE164: string | null;
}

export type MotivoDeBloqueio = "opt_out" | "sem_consentimento" | "anonimizada" | "sem_telefone";

export interface VeredictoDeContato {
	pode: boolean;
	motivo: MotivoDeBloqueio | null;
	/** Em português de clínica. Aparece na tela e no log do guarda-corpo. */
	explicacao: string;
}

/**
 * A ordem importa e não é arbitrária.
 *
 * `opt_out` vem primeiro porque é o mais forte: quem pediu para sair sai, e
 * nenhuma das outras condições reverte isso. Se a ordem fosse outra, uma pessoa
 * que saiu **e** perdeu o consentimento apareceria como "falta consentimento" —
 * e alguém marcaria a caixinha de novo achando que resolveu.
 */
export function podeReceberMensagem(e: EstadoDeContato): VeredictoDeContato {
	if (e.optedOutAt) {
		return {
			pode: false,
			motivo: "opt_out",
			explicacao: "Esta pessoa pediu para não receber mensagens. É definitivo.",
		};
	}
	if (e.anonymizedAt) {
		return {
			pode: false,
			motivo: "anonimizada",
			explicacao: "Cadastro anonimizado a pedido da titular. Não há para quem enviar.",
		};
	}
	if (!e.consentContact) {
		return {
			pode: false,
			motivo: "sem_consentimento",
			explicacao:
				"Falta a autorização de contato. Peça no próximo atendimento e marque no cadastro.",
		};
	}
	if (!e.phoneE164) {
		return {
			pode: false,
			motivo: "sem_telefone",
			explicacao: "Não há telefone no cadastro.",
		};
	}
	return { pode: true, motivo: null, explicacao: "Pode receber mensagem." };
}
