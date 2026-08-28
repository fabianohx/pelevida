/**
 * A saída da cliente.
 *
 * Vale nos dois canais e é para sempre. O arquivo é pequeno de propósito: a
 * lista de palavras é **uma só**, importada pelos dois adaptadores e pelo
 * webhook. Duas listas divergem, e a que diverge é sempre a que ninguém está
 * lendo — a que deixa alguém pedindo para sair e continuando a receber.
 */

/**
 * O que a cliente escreve para sair.
 *
 * A lista é generosa de propósito: alguém tentando sair e não conseguindo é uma
 * reclamação no Procon, e o custo de sair por engano é uma mensagem a menos.
 */
const PEDIDOS_DE_SAIDA =
	/^\s*(pare|parar|sair|remover|descadastr\w*|cancelar|stop|n[ãa]o quero|me tira|desinscrever)\b/i;

export function pediuParaSair(texto: string): boolean {
	return PEDIDOS_DE_SAIDA.test(texto.trim());
}

/**
 * A confirmação de saída.
 *
 * É a **única** mensagem que sai para quem pediu para sair, e sai porque
 * silêncio depois de "PARE" faz a pessoa mandar de novo, e de novo, achando que
 * não funcionou.
 */
export const CONFIRMACAO_DE_SAIDA =
	"Pronto, você não vai mais receber mensagens nossas. " +
	"Se um dia quiser voltar a receber, é só avisar na clínica.";

/**
 * O porquê de esta exceção não ser um bypass.
 *
 * O guarda-corpo governa a mensagem que a **plataforma resolve mandar**: ele
 * confere horário, consentimento, promessa de resultado. A confirmação de saída
 * é outra coisa — é resposta a uma mensagem que a cliente acabou de escrever, e
 * precisa sair na hora, inclusive às 22h, inclusive sem consentimento de
 * contato, inclusive para quem já está na lista de saída. Passá-la pelas treze
 * regras a adiaria para as 8h da manhã, e nessa madrugada a pessoa manda "PARE"
 * mais quatro vezes.
 *
 * O que sobra no lugar do bypass é esta função: **o único texto que pode sair
 * para quem pediu para sair é esta constante, exata**. Não existe parâmetro
 * para mandar outro. Uma refatoração que quiser aproveitar o caminho para
 * enviar qualquer outra coisa esbarra aqui.
 */
export function ehConfirmacaoDeSaida(corpo: string): boolean {
	return corpo === CONFIRMACAO_DE_SAIDA;
}
