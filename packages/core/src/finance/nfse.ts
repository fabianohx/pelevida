/**
 * A fila de emissão de NFS-e.
 *
 * O critério da tarefa é uma ausência: **falha de nota não segura o fechamento
 * de uma venda**. A prefeitura fora do ar às seis da tarde não pode impedir a
 * recepção de cobrar, e a única forma de garantir isso é a venda não esperar
 * pela nota.
 *
 * Aqui mora a política de retentativa. O adaptador sabe falar com o provedor; a
 * decisão de quando insistir e quando desistir é regra, e regra se testa sem
 * rede.
 */

export type SituacaoNaFila = "pending" | "processing" | "issued" | "failed" | "cancelled";

export interface NotaNaFila {
	id: string;
	saleId: string;
	referencia: string;
	situacao: SituacaoNaFila;
	tentativas: number;
	proximaTentativa: Date | null;
	ultimoErro: string | null;
	falhaDefinitiva: boolean;
}

/**
 * Quantas vezes insistir antes de desistir.
 *
 * Seis tentativas com a espera abaixo cobrem cerca de dezoito horas — a
 * prefeitura que cai à tarde volta de manhã, e é esse o caso comum. Mais que
 * isso vira uma nota que ninguém emitiu e ninguém viu.
 */
export const TENTATIVAS_MAXIMAS = 6;

/**
 * A espera até a próxima tentativa, em minutos.
 *
 * Cresce, e para de crescer em quatro horas. Espera exponencial sem teto
 * coloca a sexta tentativa três dias depois, e uma nota emitida três dias
 * atrasada é um problema fiscal, não uma retentativa.
 */
export const ESPERAS_MIN: readonly number[] = [1, 5, 15, 60, 240, 240];

export function esperaDaTentativa(tentativa: number): number {
	const i = Math.min(Math.max(tentativa, 1), ESPERAS_MIN.length) - 1;
	return ESPERAS_MIN[i] as number;
}

export interface DecisaoDaFila {
	situacao: SituacaoNaFila;
	tentativas: number;
	proximaTentativa: Date | null;
	falhaDefinitiva: boolean;
	/** A frase para a tela. Nunca o corpo do erro do provedor. */
	mensagem: string;
}

/**
 * O que fazer depois de uma falha.
 *
 * **Erro permanente não vira retentativa.** Recusa por CNAE errado ou por
 * município não atendido não melhora insistindo, e insistir enche o log de
 * ruído que esconde a falha temporária de verdade.
 */
export function aposFalhaNaEmissao(
	nota: Pick<NotaNaFila, "tentativas">,
	erro: { mensagem: string; temporario: boolean },
	agora: Date,
): DecisaoDaFila {
	const tentativas = nota.tentativas + 1;

	if (!erro.temporario) {
		return {
			situacao: "failed",
			tentativas,
			proximaTentativa: null,
			falhaDefinitiva: true,
			mensagem: erro.mensagem,
		};
	}

	if (tentativas >= TENTATIVAS_MAXIMAS) {
		return {
			situacao: "failed",
			tentativas,
			proximaTentativa: null,
			falhaDefinitiva: true,
			mensagem: `${erro.mensagem} Depois de ${tentativas} tentativas, a emissão parou. Emita manualmente.`,
		};
	}

	const espera = esperaDaTentativa(tentativas);
	return {
		situacao: "failed",
		tentativas,
		proximaTentativa: new Date(agora.getTime() + espera * 60_000),
		falhaDefinitiva: false,
		mensagem: `${erro.mensagem} Nova tentativa em ${espera} ${espera === 1 ? "minuto" : "minutos"}.`,
	};
}

export function aposEmissao(tentativas: number): DecisaoDaFila {
	return {
		situacao: "issued",
		tentativas: tentativas + 1,
		proximaTentativa: null,
		falhaDefinitiva: false,
		mensagem: "Nota emitida.",
	};
}

/** Se a fila deve pegar esta linha agora. */
export function estaNaVez(nota: NotaNaFila, agora: Date): boolean {
	if (nota.falhaDefinitiva) return false;
	if (nota.situacao !== "pending" && nota.situacao !== "failed") return false;
	if (nota.proximaTentativa === null) return true;
	return nota.proximaTentativa.getTime() <= agora.getTime();
}

/**
 * A frase da tela, para quem olha a venda.
 *
 * Diz o estado sem jargão de provedor. "Erro 422 no endpoint /nfse" não é uma
 * frase para a recepção.
 */
export function fraseDaNota(n: NotaNaFila): string {
	switch (n.situacao) {
		case "issued":
			return "Nota emitida.";
		case "cancelled":
			return "Nota cancelada.";
		case "processing":
			return "Emitindo a nota…";
		case "pending":
			return "Nota na fila.";
		case "failed":
			return n.falhaDefinitiva
				? `Nota não emitida. ${n.ultimoErro ?? "Emita manualmente."}`
				: `Nota ainda não emitida. ${n.ultimoErro ?? "Tentando de novo."}`;
	}
}

/**
 * A referência da nota, montada por nós.
 *
 * Sai do id da venda porque tem que ser estável: uma segunda chamada com a
 * mesma referência é reconhecida pelo provedor como a mesma nota, e é isso que
 * impede uma retentativa depois de resposta perdida virar documento fiscal
 * duplicado.
 */
export function referenciaDaVenda(saleId: string): string {
	return `venda-${saleId}`;
}
