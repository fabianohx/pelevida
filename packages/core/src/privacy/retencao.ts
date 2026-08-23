/**
 * O que acontece quando uma cliente pede para ser apagada.
 *
 * A LGPD dá o direito ao apagamento (art. 18, VI) e no mesmo artigo ressalva o
 * que outra lei obriga a guardar. Para clínica, essa outra regra é a do
 * conselho profissional: prontuário é guardado por **20 anos** a contar do
 * último atendimento (CFM Res. 1.821/2007, art. 8º).
 *
 * As duas coisas não se contradizem, mas a conclusão não é óbvia e é fácil
 * errar para qualquer um dos lados:
 *
 * - Apagar tudo é descumprir a guarda do prontuário.
 * - Não apagar nada é descumprir a LGPD.
 *
 * O caminho certo é **anonimizar o identificador e manter o conteúdo clínico**.
 * Depois disso o registro não é mais dado pessoal, e o que sobra é histórico
 * clínico sem dono — que é exatamente o que a guarda de 20 anos existe para
 * proteger.
 *
 * Este módulo decide qual dos dois é o caso, e devolve junto a frase que a
 * clínica vai ler. Decisão sem explicação vira suporte.
 */

export const ANOS_RETENCAO_PRONTUARIO = 20;

export interface SituacaoDaCliente {
	/** Existe registro clínico, documento assinado ou atendimento realizado. */
	temRegistroClinico: boolean;
	/** Data do último atendimento, se houve. */
	ultimoAtendimentoEm: Date | null;
}

export type DecisaoDeExclusao =
	| {
			acao: "apagar";
			/** Em português de clínica, sem jargão. */
			explicacao: string;
	  }
	| {
			acao: "anonimizar";
			explicacao: string;
			/** Quando a guarda expira e o registro pode ser apagado de vez. */
			retencaoAte: Date;
	  };

export function decidirExclusao(s: SituacaoDaCliente, agora: Date): DecisaoDeExclusao {
	if (!s.temRegistroClinico) {
		return {
			acao: "apagar",
			explicacao:
				"Esta pessoa não tem atendimento nem documento assinado na clínica, " +
				"então o cadastro foi apagado por completo.",
		};
	}

	const base = s.ultimoAtendimentoEm ?? agora;
	const retencaoAte = new Date(base);
	retencaoAte.setFullYear(retencaoAte.getFullYear() + ANOS_RETENCAO_PRONTUARIO);

	if (retencaoAte <= agora) {
		return {
			acao: "apagar",
			explicacao:
				`O último atendimento foi há mais de ${ANOS_RETENCAO_PRONTUARIO} anos, ` +
				"então a guarda do prontuário já venceu e o cadastro foi apagado por completo.",
		};
	}

	const ano = retencaoAte.getFullYear();
	return {
		acao: "anonimizar",
		retencaoAte,
		explicacao:
			"Nome, telefone, CPF e data de nascimento foram apagados. " +
			"O histórico de atendimento **continua guardado, sem dono**, porque o conselho " +
			`profissional obriga a manter o prontuário por ${ANOS_RETENCAO_PRONTUARIO} anos ` +
			`após o último atendimento — neste caso, até ${ano}. ` +
			"Depois dessa data ele pode ser apagado de vez.",
	};
}

/**
 * Os valores que substituem o identificador.
 *
 * Não é "apagar para null": o registro precisa continuar existindo e precisa
 * ficar **óbvio** que foi anonimizado, senão daqui a três anos alguém olha uma
 * linha sem nome e trata como erro de importação.
 *
 * `null` no telefone e no CPF é proposital — são as colunas por onde uma
 * reidentificação passaria, e uma delas é `unique`.
 */
export function valoresAnonimizados(protocolo: string): {
	name: string;
	phone_e164: null;
	cpf: null;
	birth_date: null;
	consent_contact: false;
} {
	return {
		name: `Cliente anonimizada (${protocolo})`,
		phone_e164: null,
		cpf: null,
		birth_date: null,
		consent_contact: false,
	};
}

/** Protocolo curto e legível, para a clínica citar num e-mail. */
export function protocoloDePedido(agora: Date, sufixo: string): string {
	const d = agora.toISOString().slice(0, 10).replace(/-/g, "");
	return `${d}-${sufixo.slice(0, 6).toUpperCase()}`;
}
