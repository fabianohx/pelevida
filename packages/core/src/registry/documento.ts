/**
 * CPF e CNPJ com dígito verificador, escritos aqui.
 *
 * O spec decidiu não depender de pacote para isto, e o motivo é proporção: são
 * quarenta linhas de aritmética que não mudam desde 1965, contra um pacote
 * pequeno, de mantenedor único, no caminho de cadastro de paciente. A conta de
 * risco não fecha para o outro lado.
 */

/** Só os dígitos. `123.456.789-09` e `12345678909` são o mesmo documento. */
export function apenasDigitos(v: string): string {
	return v.replace(/\D/g, "");
}

/**
 * Dígito verificador módulo 11, do jeito que a Receita define.
 *
 * Soma cada dígito pelo seu peso, tira o resto por 11, e resto menor que 2
 * vira zero. É o mesmo algoritmo para CPF e CNPJ; só os pesos mudam.
 */
function digitoModulo11(digitos: number[], pesos: number[]): number {
	const soma = digitos.reduce((acc, d, i) => acc + d * (pesos[i] ?? 0), 0);
	const resto = soma % 11;
	return resto < 2 ? 0 : 11 - resto;
}

/**
 * `11111111111` e os outros dez repetidos passam na conta de módulo 11 e não
 * são CPF de ninguém. Sem esta checagem, `00000000000` seria aceito — e é o
 * que aparece quando alguém aperta a tecla até o campo encher.
 */
function todosIguais(s: string): boolean {
	return /^(\d)\1+$/.test(s);
}

export function isValidCPF(entrada: string): boolean {
	const cpf = apenasDigitos(entrada);
	if (cpf.length !== 11 || todosIguais(cpf)) return false;

	const d = [...cpf].map(Number);
	const primeiro = digitoModulo11(d.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
	const segundo = digitoModulo11(d.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);

	return d[9] === primeiro && d[10] === segundo;
}

export function isValidCNPJ(entrada: string): boolean {
	const cnpj = apenasDigitos(entrada);
	if (cnpj.length !== 14 || todosIguais(cnpj)) return false;

	const d = [...cnpj].map(Number);
	const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
	const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

	return (
		d[12] === digitoModulo11(d.slice(0, 12), p1) && d[13] === digitoModulo11(d.slice(0, 13), p2)
	);
}

/** `12345678909` → `123.456.789-09`. Devolve a entrada se não for CPF. */
export function formatCPF(entrada: string): string {
	const cpf = apenasDigitos(entrada);
	if (cpf.length !== 11) return entrada;
	return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

export function formatCNPJ(entrada: string): string {
	const c = apenasDigitos(entrada);
	if (c.length !== 14) return entrada;
	return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

/**
 * A forma canônica para guardar: só dígitos, ou `null`.
 *
 * O banco guarda sem pontuação porque `cpf` é único, e `123.456.789-09` com e
 * sem ponto seriam duas linhas para a mesma pessoa. A máscara é da tela.
 */
export function normalizeCPF(entrada: string | null | undefined): string | null {
	if (!entrada) return null;
	const cpf = apenasDigitos(entrada);
	return isValidCPF(cpf) ? cpf : null;
}
