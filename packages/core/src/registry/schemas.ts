import { z } from "zod";
import { isValidCPF, normalizeCPF } from "./documento";
import { toE164BR } from "./telefone";

/**
 * As formas que entram no banco.
 *
 * A validação mora aqui, no domínio, e não no formulário: o mesmo cadastro vai
 * chegar pelo importador do Belle (Task 46) e pelo atendimento conversacional
 * (Task 45). Regra que vive na tela é regra que só vale para quem passa pela
 * tela.
 *
 * Normalização de telefone e CPF acontece **no parse**, não depois. Assim não
 * existe caminho que grave um número em formato diferente por ter esquecido de
 * chamar a função.
 */

const nome = z.string().trim().min(2, "Nome muito curto.").max(120, "Nome muito longo.");

/**
 * Texto opcional que aceita `null`.
 *
 * `form.get("campo")` devolve **`null`** quando o campo não existe no
 * formulário, e `z.optional()` só aceita `undefined`. A diferença custou um
 * cadastro que falhava com "Invalid input" num campo que a tela nem mostra.
 * Os outros dois consumidores destes schemas — o importador do Belle e o
 * atalho conversacional — também mandam `null`.
 */
const textoOpcional = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.nullish()
		.transform((v) => v || null);

export const clientSchema = z.object({
	name: nome,
	/**
	 * Normalizado no parse. Inválido vira `null` aqui — quem precisa distinguir
	 * "vazio" de "errado" usa `validarCliente`, que ainda tem o texto original.
	 */
	phone: z
		.string()
		.trim()
		.nullish()
		.transform((v) => (v ? toE164BR(v) : null)),
	cpf: z
		.string()
		.trim()
		.nullish()
		.transform((v) => (v ? normalizeCPF(v) : null)),
	birthDate: textoOpcional(10),
	/** LGPD: sem isto, o guarda-corpo bloqueia toda mensagem para esta pessoa. */
	consentContact: z.coerce.boolean().default(false),
});

export type ClientInput = z.infer<typeof clientSchema>;

/**
 * Validação que precisa do texto original para dar mensagem útil.
 *
 * O `transform` do Zod perde a entrada, então "telefone inválido" viraria
 * "campo vazio" em silêncio — e um cadastro sem telefone é um cliente que o
 * motor nunca alcança.
 */
export function validarCliente(bruto: {
	name?: unknown;
	phone?: unknown;
	cpf?: unknown;
	birthDate?: unknown;
	consentContact?: unknown;
}): { ok: true; valor: ClientInput } | { ok: false; erros: Record<string, string> } {
	const erros: Record<string, string> = {};

	const tel = typeof bruto.phone === "string" ? bruto.phone.trim() : "";
	if (tel && !toE164BR(tel)) {
		erros.phone = "Telefone inválido. Precisa de DDD, e celular tem nove dígitos.";
	}

	const doc = typeof bruto.cpf === "string" ? bruto.cpf.trim() : "";
	if (doc && !isValidCPF(doc)) erros.cpf = "CPF inválido.";

	const r = clientSchema.safeParse(bruto);
	if (!r.success) {
		for (const issue of r.error.issues) {
			const campo = String(issue.path[0] ?? "form");
			erros[campo] ??= issue.message;
		}
	}

	if (Object.keys(erros).length) return { ok: false, erros };
	return { ok: true, valor: (r as { data: ClientInput }).data };
}

export const PRIVACY_CLASSES = ["public", "sensitive"] as const;
export type PrivacyClass = (typeof PRIVACY_CLASSES)[number];

export const INTERVAL_SOURCES = ["clinical", "market", "clinic"] as const;
export type IntervalSource = (typeof INTERVAL_SOURCES)[number];

export const serviceSchema = z.object({
	name: nome,
	displayName: textoOpcional(80),
	durationMinutes: z.coerce.number().int().min(5).max(600),
	priceCents: z.coerce.number().int().min(0),
	category: textoOpcional(60),
	/** Null = procedimento sem ciclo de retorno. Não é o mesmo que zero. */
	/**
	 * Null = procedimento sem ciclo. Campo vazio chega como `""`, que o
	 * `z.coerce.number()` transformaria em zero — e zero dia de retorno faria o
	 * motor cobrar volta todo dia.
	 */
	returnIntervalDays: z
		.union([z.literal(""), z.null(), z.undefined(), z.coerce.number().int().min(1).max(3650)])
		.transform((v) => (typeof v === "number" ? v : null)),
	intervalSource: z
		.enum(INTERVAL_SOURCES)
		.nullish()
		.transform((v) => v ?? "clinic"),
	/**
	 * `sensitive` é o que impede o tratamento de virar assunto de mensagem.
	 * Editável pela clínica de propósito: a lista de termos acerta a maioria e
	 * quem conhece o serviço é quem sabe o resto.
	 */
	privacyClass: z
		.enum(PRIVACY_CLASSES)
		.nullish()
		.transform((v) => v ?? "public"),
	active: z.coerce.boolean().default(true),
});

export type ServiceInput = z.infer<typeof serviceSchema>;
