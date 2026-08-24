/**
 * O que o motor precisa de um modelo de linguagem. Duas coisas, não mais.
 *
 * `compose` escreve **uma** mensagem a partir de fatos já filtrados. `run`
 * executa **um turno** de agente, com as ferramentas que ele recebeu.
 *
 * A porta nunca decide o que um agente pode fazer. As ferramentas chegam aqui
 * já conferidas pelo runtime; este arquivo só as repassa. Se a decisão de
 * permissão morasse aqui, ela mudaria junto com o fornecedor.
 */

export interface LlmProvider {
	compose(input: ComposeInput): Promise<ComposeResult>;
	run(input: AgentRunInput): Promise<AgentRunResult>;
}

// ── composição de mensagem ────────────────────────────────────────────

export interface ComposeInput {
	clientFirstName: string;
	/**
	 * Já passou pelo filtro de privacidade e pela normalização de nome.
	 * `null` significa "não há assunto que possa ser citado" — e o modelo
	 * **não é avisado disso**. Ele simplesmente nunca recebe a informação.
	 */
	subject: string | null;
	kind: string;
	/** Exatamente os fatos que a mensagem pode citar. Nada além. */
	facts: Record<string, string>;
	/**
	 * O que a clínica anotou sobre esta cliente em campos personalizados.
	 *
	 * Separado de `facts` de propósito. `facts` são números que o motor
	 * calculou; isto é texto que uma pessoa digitou, liberado campo a campo pela
	 * clínica e já passado pelo filtro de privacidade e pela limpeza de
	 * injeção. Misturar os dois faria a lista branca por espécie de
	 * oportunidade — que protege `facts` — parecer valer para algo que ela não
	 * cobre.
	 */
	clientFields: Record<string, string>;
	/** Trecho de tom da clínica, do acervo. */
	clinicVoice: string;
	maxChars: number;
}

export interface ComposeResult {
	body: string;
	/** Quais fatos o modelo disse ter usado. Entra na auditoria. */
	usedFacts: string[];
	uso: UsoDoModelo;
}

// ── um turno de agente ────────────────────────────────────────────────

export interface ToolSpec {
	/** O nome da capacidade concedida. O runtime já conferiu. */
	name: string;
	description: string;
	/** JSON Schema dos argumentos. */
	inputSchema: Record<string, unknown>;
}

export interface MensagemDeTurno {
	role: "user" | "assistant";
	content: string;
}

export interface AgentRunInput {
	/**
	 * Montado por `corpus/assemble`: preâmbulo, prompt-mestre, prompt do
	 * agente, trechos e — por último — os trilhos. A ordem é garantida lá.
	 */
	system: string;
	messages: MensagemDeTurno[];
	tools: ToolSpec[];
	/**
	 * Parada dura. O runtime aborta o turno em vez de truncar em silêncio —
	 * resposta truncada parece resposta.
	 */
	maxTokens: number;
	/** Qual modelo. Por agente, porque nem todo agente merece o mesmo custo. */
	model: string;
}

export type MotivoDeParada = "end" | "tool_use" | "budget" | "error";

export interface ChamadaDeFerramenta {
	id: string;
	capability: string;
	args: unknown;
}

export interface AgentRunResult {
	text: string;
	toolCalls: ChamadaDeFerramenta[];
	stopReason: MotivoDeParada;
	uso: UsoDoModelo;
	/** Preenchido quando `stopReason` é `error`. */
	erro?: string;
}

/**
 * O que a execução custou.
 *
 * Devolvido **em toda chamada, inclusive nas que falham**. A decisão 14 é "um
 * número só" de mensalidade, e trabalho de agente é custo variável contra preço
 * fixo: chamada que estoura também gastou token, e não contá-la é subestimar a
 * conta exatamente no dia em que ela cresce.
 */
export interface UsoDoModelo {
	tokensIn: number;
	tokensOut: number;
	/** Quantos vieram de cache. Zero persistente é sinal de cache quebrado. */
	tokensCacheRead: number;
	tokensCacheWrite: number;
	costCents: number;
	model: string;
}

export const USO_ZERO = (model: string): UsoDoModelo => ({
	tokensIn: 0,
	tokensOut: 0,
	tokensCacheRead: 0,
	tokensCacheWrite: 0,
	costCents: 0,
	model,
});
