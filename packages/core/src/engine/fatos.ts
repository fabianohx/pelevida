import type { DiaCivil } from "./comportamental";
import type { AtendimentoRecente, ClienteParaVarredura } from "./detectores";
import { diasAteOAniversario, diasEntre } from "./detectores";

/**
 * Os fatos que o motor sabe sobre uma cliente, num mapa.
 *
 * A lista branca de `FATOS_PERMITIDOS` escolhe **quais** desses saem por
 * espécie de oportunidade. Este arquivo produz o balde inteiro; ele não decide
 * nada sobre privacidade e não deve — juntar as duas responsabilidades faria a
 * lista branca depender de quem a alimenta.
 *
 * Todo valor é **string**, e é assim de propósito: eles vão para um prompt.
 * Número que chega ao modelo como número volta formatado de um jeito diferente
 * a cada vez.
 *
 * O que **não** está aqui: `diaDaVaga` e `horaDaVaga`, os dois fatos de
 * `schedule_gap`. Aquela espécie não tem cliente — `clientId` é vazio — e o
 * horário só existe dentro da explicação, que é texto. O card do Radar mostra
 * a explicação inteira; a mensagem, que precisaria dos dois campos, nunca sai
 * porque o guarda-corpo bloqueia mensagem sem destinatário.
 */

export interface DadosParaFatos {
	cliente: ClienteParaVarredura;
	/** O serviço do atendimento mais recente. Nulo quando ela nunca veio. */
	ultimoServico: string | null;
	hoje: DiaCivil;
}

export function fatosDaCliente(d: DadosParaFatos): Record<string, string> {
	const { cliente: c, hoje } = d;
	const fatos: Record<string, string> = {};

	if (c.ultimaVisita !== null) {
		fatos.diasDesdeUltimaVisita = String(diasEntre(c.ultimaVisita, hoje));
	}
	if (c.primeiraVisita !== null) {
		fatos.diasDesdePrimeiraVisita = String(diasEntre(c.primeiraVisita, hoje));
	}
	if (d.ultimoServico !== null && d.ultimoServico !== "") {
		fatos.servicoDoRetorno = d.ultimoServico;
	}
	/**
	 * "Sim", e nunca o valor. A lista branca de `idle_credit` já diz por quê:
	 * "você tem saldo" basta, e quanto é conversa de balcão.
	 */
	if (c.creditoCents > 0) {
		fatos.temCreditoParado = "sim";
	}
	if (c.planoVenceEm !== null) {
		fatos.diasAteVencerPlano = String(diasEntre(hoje, c.planoVenceEm));
	}
	if (c.aniversario !== null) {
		fatos.diasAteAniversario = String(diasAteOAniversario(c.aniversario, hoje));
	}

	return fatos;
}

/**
 * O serviço mais recente de cada cliente.
 *
 * Uma passada sobre a lista de atendimentos recentes, e não uma busca por
 * cliente: a varredura pergunta isso uma vez por oportunidade, e a busca linear
 * dentro do laço é como uma clínica grande fica lenta sem ninguém achar onde.
 */
export function ultimoServicoPorCliente(
	recentes: readonly AtendimentoRecente[],
): Map<string, string> {
	const mapa = new Map<string, { dia: DiaCivil; servico: string }>();

	for (const a of recentes) {
		const atual = mapa.get(a.clientId);
		if (atual === undefined || a.dia > atual.dia) {
			mapa.set(a.clientId, { dia: a.dia, servico: a.servico });
		}
	}

	return new Map([...mapa].map(([id, v]) => [id, v.servico]));
}
