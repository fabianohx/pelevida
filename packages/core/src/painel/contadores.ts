/**
 * Os números que o trilho mostra ao lado do item de menu.
 *
 * A forma mora no domínio, não em `packages/tenancy`, porque quem a lê dos dois
 * lados da fronteira: o repositório preenche no servidor e o trilho desenha no
 * navegador. Um componente cliente não pode nem **nomear** `@pelevia/tenancy` —
 * `tools/ci/check-cliente.py` recusa, e recusa com razão: basta alguém apagar a
 * palavra `type` depois para o pacote de servidor entrar no bundle.
 *
 * Um número ao lado do item é uma promessa: **tem coisa aqui esperando por
 * você**. Por isso nem todo item ganha um — só o que decai quando alguém
 * trabalha. Um trilho onde tudo pisca é um trilho que ninguém lê.
 */
export interface ContadoresDaShell {
	/** Oportunidades esperando decisão. */
	radar: number;
	/** Atendimentos de hoje que não foram cancelados nem faltaram. */
	agenda: number;
	/** Lotes fora de "em ordem". */
	estoque: number;
	/** Pedidos de titular ainda abertos. */
	privacidade: number;
}
