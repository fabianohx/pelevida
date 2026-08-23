/**
 * Telefone brasileiro em E.164.
 *
 * Normalizado **na escrita**, sempre. O motor procura cliente por telefone, o
 * WhatsApp entrega por telefone e o opt-out é registrado por telefone. Três
 * grafias do mesmo número — `(31) 99999-8888`, `31999998888`,
 * `+55 31 99999-8888` — são três pessoas diferentes para qualquer consulta, e
 * a mais cara delas é a que manda mensagem para quem pediu para sair.
 */

/** Códigos de área que existem no Brasil. Fora dessa lista, não é DDD. */
const DDD_VALIDOS = new Set([
	11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43,
	44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77,
	79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

export interface TelefoneNormalizado {
	/** `+5531999998888`. É o que vai para o banco. */
	e164: string;
	/** `(31) 99999-8888`. É o que a tela mostra. */
	exibicao: string;
	movel: boolean;
}

/**
 * Devolve `null` quando não dá para ter certeza.
 *
 * Nunca adivinha DDD. Um número sem código de área é ambíguo, e escolher o da
 * clínica transformaria um erro de digitação numa mensagem para um estranho em
 * outro estado.
 */
export function normalizePhoneBR(entrada: string | null | undefined): TelefoneNormalizado | null {
	if (!entrada) return null;

	let d = entrada.replace(/\D/g, "");

	// Prefixo internacional escrito como 0055 ou 55.
	if (d.startsWith("00")) d = d.slice(2);
	if (d.length > 11 && d.startsWith("55")) d = d.slice(2);

	// Zero de operadora na frente do DDD: 031 → 31.
	if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
	if (d.length === 12 && d.startsWith("0")) d = d.slice(1);

	if (d.length !== 10 && d.length !== 11) return null;

	const ddd = Number(d.slice(0, 2));
	if (!DDD_VALIDOS.has(ddd)) return null;

	const assinante = d.slice(2);

	/**
	 * Onze dígitos: celular, e o primeiro do assinante tem que ser 9. Dez
	 * dígitos: fixo, e o primeiro tem que ser de 2 a 5. Um "celular" de dez
	 * dígitos é número antigo de antes do nono dígito — não dá para completar
	 * sozinho, porque nem todo DDD ganhou o 9 na mesma data.
	 */
	const movel = assinante.length === 9;
	if (movel && !assinante.startsWith("9")) return null;
	if (!movel && !/^[2-5]/.test(assinante)) return null;

	const exibicao = movel
		? `(${d.slice(0, 2)}) ${assinante.slice(0, 5)}-${assinante.slice(5)}`
		: `(${d.slice(0, 2)}) ${assinante.slice(0, 4)}-${assinante.slice(4)}`;

	return { e164: `+55${d}`, exibicao, movel };
}

/** Só o E.164, ou `null`. Atalho para o caminho de escrita. */
export function toE164BR(entrada: string | null | undefined): string | null {
	return normalizePhoneBR(entrada)?.e164 ?? null;
}

/** `+5531999998888` → `(31) 99999-8888`. Para ler o que está no banco. */
export function formatPhoneBR(e164: string | null | undefined): string {
	if (!e164) return "";
	return normalizePhoneBR(e164)?.exibicao ?? e164;
}
