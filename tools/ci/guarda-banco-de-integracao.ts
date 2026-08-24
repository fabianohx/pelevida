/**
 * A suíte de integração não roda contra o banco de desenvolvimento.
 *
 * Estes testes rodam `drop schema public cascade` no banco de controle que
 * receberem. Apontá-los para `pelevia_control_dev` — que é o que acontece
 * quando alguém faz `set -a; . ./.env.dev` antes de rodar — apaga a clínica, o
 * login e o mapeamento de shard. O sintoma é uma tela de "nenhuma clínica
 * ativa" que não parece ter nada a ver com testes, e a recuperação é
 * reconstruir tudo com os seeds.
 *
 * Aconteceu em 2026-08-23. O aviso já estava no README; o aviso não bastou.
 */
export default function guarda(): void {
	const url = process.env.CONTROL_DATABASE_URL;
	if (!url?.endsWith("_dev")) return;

	throw new Error(
		`CONTROL_DATABASE_URL aponta para o banco de desenvolvimento (${url.split("/").pop()}).\n` +
			"A suíte de integração derruba o schema do banco que recebe. Use o de teste:\n" +
			"  CONTROL_DATABASE_URL=postgres://pelevia:pelevia@127.0.0.1:55432/pelevia_control \\\n" +
			"    pnpm test:integration",
	);
}
