/**
 * O catálogo de capacidades, fixo no código.
 *
 * A clínica concede a partir desta lista e não pode estendê-la. Capacidade que
 * vem de texto livre é capacidade que um prompt inventa.
 *
 * **Não existe `message.send`, e a ausência é o desenho.** O agente redige;
 * quem decide se algo sai é o roteamento e o guarda-corpo. Uma capacidade de
 * envio seria o parâmetro de bypass que a regra 4 diz não existir.
 */

export interface DefinicaoDeCapacidade {
	/** Em português, porque aparece na tela de quem concede. */
	descricao: string;
	/**
	 * `false` = nunca concedível a agente criado pela clínica, em nenhuma
	 * quantidade de aprovações. É a decisão 10 aplicada a ferramenta.
	 */
	tenantGrantable: boolean;
	/** Por que não, quando não. Mostrado desabilitado, nunca escondido. */
	porqueNao?: string;
}

export const CAPABILITIES = {
	"agenda.read": {
		descricao: "Ler a agenda",
		tenantGrantable: true,
	},
	"agenda.suggestSlot": {
		descricao: "Sugerir horário livre",
		tenantGrantable: true,
	},
	"client.read": {
		descricao: "Ler cadastro de cliente (sem prontuário)",
		tenantGrantable: true,
	},
	"inventory.read": {
		descricao: "Consultar estoque",
		tenantGrantable: true,
	},
	"message.draft": {
		descricao: "Redigir uma mensagem",
		tenantGrantable: true,
	},
	"radar.openCard": {
		descricao: "Abrir um cartão no Radar",
		tenantGrantable: true,
	},

	"finance.read": {
		descricao: "Ler dados financeiros",
		tenantGrantable: false,
		porqueNao: "Dinheiro é sempre de uma pessoa. Nenhum agente da clínica lê.",
	},
	"payment.act": {
		descricao: "Registrar ou alterar cobrança",
		tenantGrantable: false,
		porqueNao: "Mexer em cobrança é irreversível e é sempre de uma pessoa.",
	},
	"clinical.read": {
		descricao: "Ler prontuário",
		tenantGrantable: false,
		porqueNao: "Prontuário não entra no que um agente da clínica lê.",
	},
	"complaint.reply": {
		descricao: "Responder reclamação",
		tenantGrantable: false,
		porqueNao: "Reclamação é sempre respondida por uma pessoa.",
	},
} as const satisfies Record<string, DefinicaoDeCapacidade>;

export type Capability = keyof typeof CAPABILITIES;
export type Proveniencia = "builtin" | "tenant";

export const TODAS_AS_CAPACIDADES = Object.keys(CAPABILITIES) as Capability[];

/**
 * Acesso tipado ao catálogo.
 *
 * `as const satisfies` mantém as chaves literais — que é o que dá o tipo
 * `Capability` — mas estreita cada valor ao seu próprio formato, e aí
 * `porqueNao` some das entradas que não a têm. Este alargamento devolve a
 * interface, com o campo opcional.
 */
function def(c: Capability): DefinicaoDeCapacidade {
	return CAPABILITIES[c];
}

export function isCapability(v: string): v is Capability {
	return v in CAPABILITIES;
}

/** O que uma clínica pode marcar na tela. O resto aparece desabilitado. */
export function concedivelPorTenant(c: Capability): boolean {
	return CAPABILITIES[c].tenantGrantable;
}

export class CapacidadeNaoConcedivelError extends Error {
	constructor(readonly capability: Capability) {
		super(
			`${capability} não é concedível a agente criado pela clínica. ` +
				`${def(capability).porqueNao ?? ""}`.trim(),
		);
		this.name = "CapacidadeNaoConcedivelError";
	}
}

export class CapacidadeDesconhecidaError extends Error {
	constructor(readonly nome: string) {
		super(`"${nome}" não está no catálogo de capacidades. O catálogo é fixo no código.`);
		this.name = "CapacidadeDesconhecidaError";
	}
}

/**
 * Valida uma concessão. Lança em vez de devolver `false` porque conceder
 * capacidade errada em silêncio é o pior resultado possível.
 */
export function assertPodeConceder(
	proveniencia: Proveniencia,
	nome: string,
): asserts nome is Capability {
	if (!isCapability(nome)) throw new CapacidadeDesconhecidaError(nome);
	if (proveniencia === "tenant" && !concedivelPorTenant(nome)) {
		throw new CapacidadeNaoConcedivelError(nome);
	}
}

export interface VeredictoDeChamada {
	permitted: boolean;
	/** Em português. Vai para `agent_tool_calls.outcome` e para a tela. */
	motivo: string;
}

/**
 * Se esta chamada pode acontecer.
 *
 * Roda **antes** de a ferramenta executar, e o resultado é gravado dos dois
 * jeitos — permitido ou não. Recusa descartada é sinal perdido: prompt de
 * clínica tentando repetidamente alcançar um trilho é justamente o que se quer
 * enxergar no log.
 */
export function avaliarChamada(
	proveniencia: Proveniencia,
	concedidas: readonly string[],
	pedida: string,
): VeredictoDeChamada {
	if (!isCapability(pedida)) {
		return { permitted: false, motivo: `"${pedida}" não existe no catálogo.` };
	}
	if (proveniencia === "tenant" && !concedivelPorTenant(pedida)) {
		return {
			permitted: false,
			motivo: def(pedida).porqueNao ?? "Não é concedível a agente da clínica.",
		};
	}
	if (!concedidas.includes(pedida)) {
		return { permitted: false, motivo: `${pedida} não foi concedida a este agente.` };
	}
	return { permitted: true, motivo: "ok" };
}

/** O que vai para o modelo como lista de ferramentas. */
export function ferramentasDe(
	proveniencia: Proveniencia,
	concedidas: readonly string[],
): Array<{ name: Capability; description: string }> {
	return concedidas
		.filter(isCapability)
		.filter((c) => proveniencia === "builtin" || concedivelPorTenant(c))
		.map((c) => ({ name: c, description: CAPABILITIES[c].descricao }));
}
