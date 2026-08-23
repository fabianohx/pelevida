/**
 * Papéis e o que cada um pode.
 *
 * Uma matriz explícita, e não hierarquia por número. "Gerente é dono menos um"
 * parece econômico até o dia em que um papel precisa de algo que o de cima não
 * tem — e aí o número já foi usado em vinte lugares.
 */

export const ROLES = ["owner", "manager", "receptionist", "professional"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(v: string): v is Role {
	return (ROLES as readonly string[]).includes(v);
}

export const ACTIONS = [
	// agenda e atendimento
	"agenda.read",
	"agenda.write",
	"attendance.markDone",
	// cadastros
	"registry.read",
	"registry.write",
	// clínico
	"clinical.read",
	"clinical.write",
	// dinheiro
	"finance.read",
	"finance.write",
	"pos.sell",
	// o motor
	"radar.read",
	"radar.act",
	"autopilot.configure",
	// base de IA
	"corpus.read",
	"corpus.write",
	"agents.read",
	"agents.write",
	// plataforma
	"users.manage",
	"clinic.settings",
	"lgpd.handleRequest",
] as const;
export type Action = (typeof ACTIONS)[number];

const MATRIZ: Record<Role, readonly Action[]> = {
	owner: ACTIONS,

	manager: [
		"agenda.read",
		"agenda.write",
		"attendance.markDone",
		"registry.read",
		"registry.write",
		"clinical.read",
		"finance.read",
		"finance.write",
		"pos.sell",
		"radar.read",
		"radar.act",
		"autopilot.configure",
		"corpus.read",
		"corpus.write",
		"agents.read",
		"agents.write",
		"lgpd.handleRequest",
	],

	/**
	 * A recepção aprova mensagem e vende, e **não** lê prontuário. É quem mais
	 * usa o sistema e quem menos precisa do dado clínico; dar acesso "porque é
	 * mais simples" é o caminho normal para um vazamento.
	 */
	receptionist: [
		"agenda.read",
		"agenda.write",
		"registry.read",
		"registry.write",
		"pos.sell",
		"radar.read",
		"radar.act",
		"corpus.read",
		"agents.read",
	],

	/**
	 * O profissional vive no celular e faz três coisas: ver quem é a próxima,
	 * registrar o que fez, marcar como feito. Nada de dinheiro.
	 */
	professional: [
		"agenda.read",
		"attendance.markDone",
		"registry.read",
		"clinical.read",
		"clinical.write",
	],
};

export function can(role: Role, action: Action): boolean {
	return MATRIZ[role].includes(action);
}

/** Todas as ações de um papel. Usado para montar a navegação. */
export function actionsOf(role: Role): readonly Action[] {
	return MATRIZ[role];
}

export class ForbiddenError extends Error {
	constructor(
		readonly role: Role,
		readonly action: Action,
	) {
		super(`Papel ${role} não pode ${action}.`);
		this.name = "ForbiddenError";
	}
}

export function assertCan(role: Role, action: Action): void {
	if (!can(role, action)) throw new ForbiddenError(role, action);
}
