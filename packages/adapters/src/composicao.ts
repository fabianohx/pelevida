import type { ComposeInput } from "@pelevia/ports";

/**
 * O texto que pede a mensagem ao modelo, igual em todo fornecedor.
 *
 * Mora fora dos adaptadores porque **a mensagem não pode mudar quando o motor
 * muda**. Duas cópias deste prompt divergem — uma ganha uma frase, a outra não
 * — e o sintoma seria a clínica no motor A recebendo texto melhor que a do
 * motor B, sem nada no código dizendo por quê. É a mesma razão de
 * `privacy/terms.ts` ser uma lista só.
 *
 * O que **é** do adaptador: contabilidade de token, tradução de chamada de
 * ferramenta, motivo de parada. Isso muda com o fornecedor de verdade.
 */

/**
 * Fixo, e primeiro. É o que faz o cache de prefixo funcionar nos dois
 * fornecedores: qualquer byte diferente aqui invalida tudo depois dele.
 */
export const SYSTEM_DA_COMPOSICAO =
	"Você escreve uma mensagem curta de WhatsApp em nome de uma clínica de estética.\n" +
	"Use apenas os fatos fornecidos. Não invente data, procedimento ou profissional.\n" +
	"Não prometa resultado — a Resolução CFM 2.336/2023 proíbe.\n" +
	"Tom adulto e direto, sem entusiasmo de vendedor e sem emoji.\n" +
	"Responda apenas com o texto da mensagem.";

function listar(pares: Record<string, string>): string {
	return Object.entries(pares)
		.map(([k, v]) => `- ${k}: ${v}`)
		.join("\n");
}

/**
 * O que varia por cliente. Vai na mensagem, nunca no sistema.
 *
 * As anotações da clínica saem num bloco próprio, e rotuladas como anotação. O
 * modelo trata "última visita: há 45 dias" e "quem indicou: Marina" de formas
 * diferentes, e deve mesmo: o primeiro é conta do sistema, o segundo é alguém
 * tendo digitado aquilo.
 */
export function pedidoDaComposicao(input: ComposeInput): string {
	const anotacoes = listar(input.clientFields);

	return (
		`Primeiro nome: ${input.clientFirstName}\n` +
		`Assunto que pode ser citado: ${input.subject ?? "nenhum — fale de forma geral"}\n` +
		`Tipo: ${input.kind}\n` +
		`Tom da clínica: ${input.clinicVoice}\n` +
		`Limite: ${input.maxChars} caracteres\n\n` +
		`Fatos permitidos:\n${listar(input.facts)}` +
		(anotacoes === ""
			? ""
			: `\n\nO que a clínica anotou sobre ela (use se ajudar, ignore se não):\n${anotacoes}`)
	);
}
