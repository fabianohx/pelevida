import { contemDadoPessoalObvio, termosSensiveisEm } from "../privacy/terms";

/**
 * A classificação de privacidade, na porta do acervo.
 *
 * O filtro de composição já protegia os fatos que o motor monta sobre uma
 * cliente. Documento subido pela clínica é **outro caminho** até o modelo, e o
 * desenho original não o cobria: uma tabela de preços tudo bem, um PDF de
 * protocolo com o nome de três pacientes nos exemplos não — e quem sobe não vai
 * reparar.
 *
 * Roda na **entrada**, não na recuperação. Filtrar na hora de recuperar
 * deixaria o texto sensível numa tabela que um bug de montagem de prompt
 * alcança; classificar na porta faz do estado do banco a garantia.
 *
 * **Não faz chamada de rede.** Perguntar a um modelo se um texto é sensível
 * significa mandar o texto para o modelo, que é exatamente o que esta regra
 * existe para impedir. É casamento de termo, padrão de CPF/telefone/data e um
 * cruzamento com os nomes das clientes da própria clínica.
 */

export type PrivacyClass = "public" | "sensitive" | "unclassified";

export interface Classificacao {
	privacy: Exclude<PrivacyClass, "unclassified">;
	/** Por que, em português que a clínica resolve. */
	motivo: string;
	/** O que bateu. Vazio quando é `public`. */
	evidencia: string[];
}

export interface ContextoDaClinica {
	/** Nomes das clientes cadastradas. É o que pega o documento sem palavra-chave. */
	nomesDeClientes: readonly string[];
}

/**
 * Nome com pelo menos duas partes e sobrenome de 3+ letras.
 *
 * "Ana" sozinha casaria com metade dos documentos da clínica e classificaria
 * tudo como sensível — e classificador que marca tudo é classificador que
 * alguém desliga.
 */
function nomesProcuraveis(nomes: readonly string[]): string[] {
	return nomes
		.map((n) => n.trim())
		.filter((n) => {
			const partes = n.split(/\s+/).filter(Boolean);
			return partes.length >= 2 && (partes.at(-1)?.length ?? 0) >= 3;
		});
}

function normalizar(s: string): string {
	return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

export function classificar(texto: string, ctx: ContextoDaClinica): Classificacao {
	const termos = termosSensiveisEm(texto);
	if (termos.length > 0) {
		return {
			privacy: "sensitive",
			motivo:
				"O texto cita tratamento ligado a medicamento, gordura, emagrecimento ou região " +
				"íntima. Documento assim não pode virar assunto de mensagem.",
			evidencia: termos,
		};
	}

	/**
	 * O cruzamento com a base de clientes é o que pega o caso que a lista de
	 * termos não pega: um protocolo que nomeia uma paciente real e não contém
	 * nenhuma palavra sensível.
	 */
	const alvo = normalizar(texto);
	const citados = nomesProcuraveis(ctx.nomesDeClientes).filter((n) => alvo.includes(normalizar(n)));
	if (citados.length > 0) {
		return {
			privacy: "sensitive",
			motivo:
				"O texto cita pelo nome " +
				(citados.length === 1 ? "uma cliente" : `${citados.length} clientes`) +
				" da clínica. Documento com nome de paciente não entra no que os agentes leem.",
			evidencia: citados,
		};
	}

	if (contemDadoPessoalObvio(texto)) {
		return {
			privacy: "sensitive",
			motivo: "O texto tem CPF, telefone ou data de nascimento.",
			evidencia: ["dado pessoal"],
		};
	}

	return { privacy: "public", motivo: "Nada sensível encontrado.", evidencia: [] };
}

/**
 * Quando o documento é denso demais em achados para valer a pena guardar.
 *
 * Um PDF com dezenas de nomes de paciente não é "um documento sensível", é a
 * base de clientes em outro formato. Vai para a quarentena inteiro, com o
 * motivo, em vez de virar trechos que ninguém vai conseguir auditar.
 */
export const LIMITE_QUARENTENA = 10;

export function deveQuarentenar(c: Classificacao): boolean {
	return c.privacy === "sensitive" && c.evidencia.length >= LIMITE_QUARENTENA;
}
