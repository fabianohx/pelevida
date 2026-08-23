import type { CategoriaDoTemplate, EspecieDeCanal } from "@pelevia/ports";
import type { EspecieDeOportunidade } from "./detectores";

/**
 * As regras do canal que não são de nenhum adaptador em particular.
 *
 * Classificação de template, ritmo de aquecimento e a lista de saída. As três
 * valem igual nos dois canais, e escrevê-las em cada adaptador daria duas
 * versões — sendo que uma delas é a que decide se um número é banido.
 */

/**
 * A categoria de cada espécie de mensagem.
 *
 * **Muda o preço por mensagem**, e classificar errado tem custo nos dois
 * sentidos: oferta declarada como utilitária derruba a conta; utilitária
 * declarada como oferta é dinheiro jogado fora todo mês.
 *
 * A régua: `utility` é o que a cliente **espera** receber por ter contratado
 * algo. `marketing` é tudo que tenta trazê-la de volta.
 */
export const CATEGORIA_DA_ESPECIE: Record<EspecieDeOportunidade, CategoriaDoTemplate> = {
	/** Ela comprou um tratamento com ciclo; o lembrete é do que ela contratou. */
	return_due: "utility",
	/** Crédito e plano são dela: avisar é obrigação, não oferta. */
	idle_credit: "utility",
	plan_expiring: "utility",
	post_procedure: "utility",

	/** Trazer de volta é marketing, por mais gentil que seja o texto. */
	lapsed: "marketing",
	first_visit_risk: "marketing",
	birthday: "marketing",
	schedule_gap: "marketing",
};

/**
 * A janela de conversa livre da Meta.
 *
 * Dentro de 24h da última mensagem **da cliente**, texto livre. Fora dela, só
 * template aprovado. A conta é sobre a mensagem dela, não sobre a nossa — é o
 * erro clássico, e ele aparece como "template não aprovado" em produção.
 */
export const JANELA_LIVRE_HORAS = 24;

export function precisaDeTemplate(horasDesdeAMensagemDaCliente: number | null): boolean {
	if (horasDesdeAMensagemDaCliente === null) return true;
	return horasDesdeAMensagemDaCliente >= JANELA_LIVRE_HORAS;
}

// ── aquecimento do número ─────────────────────────────────────────────

/**
 * Quantas mensagens por dia, por dia de vida do canal.
 *
 * Número novo mandando duzentas mensagens no primeiro dia é banido no
 * primeiro dia. A rampa é a diferença entre um canal que dura e um número
 * queimado — e número de WhatsApp banido **não volta**.
 */
export const RAMPA_DE_AQUECIMENTO: readonly number[] = [
	10, 20, 40, 60, 80, 100, 120, 150, 180, 200,
];

export const TETO_DIARIO = 250;

export function limiteDoDia(diasDeVida: number): number {
	if (diasDeVida < 0) return 0;
	return RAMPA_DE_AQUECIMENTO[diasDeVida] ?? TETO_DIARIO;
}

/**
 * O intervalo entre envios, em milissegundos.
 *
 * **Sorteado, nunca fixo.** Uma cadência exata de trinta segundos é a
 * assinatura mais óbvia de um robô, e é o que os detectores da Meta procuram.
 * Um humano manda mensagem em intervalos irregulares.
 *
 * Recebe o sorteio por parâmetro para o teste poder fixá-lo: aleatoriedade em
 * função pura é aleatoriedade que não se testa.
 */
export const INTERVALO_MIN_MS = 8_000;
export const INTERVALO_MAX_MS = 45_000;

export function intervaloEntreEnvios(sorteio: number): number {
	const faixa = INTERVALO_MAX_MS - INTERVALO_MIN_MS;
	return Math.round(INTERVALO_MIN_MS + Math.min(Math.max(sorteio, 0), 1) * faixa);
}

export interface EstadoDoCanal {
	especie: EspecieDeCanal;
	diasDeVida: number;
	enviadasHoje: number;
	suspenso: boolean;
	/** Quando a clínica aceitou o risco. Nulo = canal de QR não pode enviar. */
	riscoAceitoEm: Date | null;
}

export type MotivoDeBloqueioDoCanal =
	| "suspenso"
	| "sem_aceite_de_risco"
	| "limite_do_dia"
	| "aquecendo";

export type PodeEnviar =
	| { pode: true; restamHoje: number }
	| { pode: false; motivo: MotivoDeBloqueioDoCanal; mensagem: string };

/**
 * Se o canal pode mandar mais uma agora.
 *
 * O canal oficial não tem rampa: a Meta faz o controle dela do lado de lá, e
 * inventar uma nossa só atrasaria mensagem legítima.
 */
export function podeEnviar(c: EstadoDoCanal): PodeEnviar {
	if (c.suspenso) {
		return {
			pode: false,
			motivo: "suspenso",
			mensagem: "O canal está suspenso. Nada sai por ele até ser reconectado.",
		};
	}

	if (c.especie === "whatsapp_qr" && c.riscoAceitoEm === null) {
		/**
		 * Sem aceite, nem uma mensagem. O banco também recusa a linha, e a
		 * duplicação é deliberada: é a única barreira que protege a clínica de
		 * uma decisão que ela não sabia estar tomando.
		 */
		return {
			pode: false,
			motivo: "sem_aceite_de_risco",
			mensagem: "Este canal precisa do aceite de risco antes do primeiro envio.",
		};
	}

	if (c.especie === "whatsapp_cloud") {
		return { pode: true, restamHoje: Number.POSITIVE_INFINITY };
	}

	const limite = limiteDoDia(c.diasDeVida);
	if (c.enviadasHoje >= limite) {
		const aquecendo = c.diasDeVida < RAMPA_DE_AQUECIMENTO.length;
		return {
			pode: false,
			motivo: aquecendo ? "aquecendo" : "limite_do_dia",
			mensagem: aquecendo
				? `O número está em aquecimento: ${limite} mensagens hoje. Amanhã sobe.`
				: `Limite diário de ${limite} mensagens atingido.`,
		};
	}

	return { pode: true, restamHoje: limite - c.enviadasHoje };
}

// ── detecção de banimento ─────────────────────────────────────────────

/**
 * O que parece banimento.
 *
 * Desconexão acontece o tempo todo — sinal, celular desligado, sessão expirada.
 * Banimento é diferente e **não volta**: continuar tentando reconectar um
 * número banido é o que transforma uma suspeita em confirmação.
 */
const SINAIS_DE_BANIMENTO = /\b(401|403|banned|forbidden|conflict|logged.?out|blocked)\b/i;

export interface Desconexao {
	codigo: number | null;
	mensagem: string;
	/** Quantas vezes desconectou nas últimas 24h. */
	seguidas: number;
}

export const DESCONEXOES_ATE_SUSPEITAR = 3;

export type LeituraDaDesconexao =
	| { banimento: true; mensagemParaAClinica: string; mensagemParaNos: string }
	| { banimento: false; reconectar: true }
	| { banimento: false; reconectar: false; mensagemParaAClinica: string };

export function lerDesconexao(d: Desconexao): LeituraDaDesconexao {
	const pareceBanimento =
		SINAIS_DE_BANIMENTO.test(d.mensagem) || d.codigo === 401 || d.codigo === 403;

	if (pareceBanimento) {
		return {
			banimento: true,
			/**
			 * A frase para a clínica não usa jargão e **não promete recuperação**.
			 * Número banido não volta, e dizer "vamos tentar reconectar" adia a
			 * decisão que ela precisa tomar hoje.
			 */
			mensagemParaAClinica:
				"O WhatsApp desconectou este número e não vai aceitar reconexão. " +
				"Números bloqueados pelo WhatsApp não são recuperados. " +
				"Use o canal oficial ou cadastre outro número.",
			mensagemParaNos: `Possível banimento: código ${d.codigo ?? "?"} — ${d.mensagem}`,
		};
	}

	if (d.seguidas >= DESCONEXOES_ATE_SUSPEITAR) {
		return {
			banimento: false,
			reconectar: false,
			mensagemParaAClinica:
				`O canal caiu ${d.seguidas} vezes hoje. Paramos de tentar para não piorar. ` +
				"Confira se o celular está conectado.",
		};
	}

	return { banimento: false, reconectar: true };
}
