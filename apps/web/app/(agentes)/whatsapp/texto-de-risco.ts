/**
 * O texto que a clínica precisa ler antes de conectar um número por QR.
 *
 * Vive em código e é **versionado**: o número da versão vai para a linha do
 * canal junto com o hash do corpo. Trocar uma palavra sem subir a versão faria
 * o hash gravado ontem não bater com o texto de hoje — que é exatamente o
 * sintoma de uma prova quebrada, e é por isso que o teste confere os dois.
 *
 * Regra ao editar: **suba a versão**. Nunca edite uma versão publicada.
 */

export const VERSAO_DO_TEXTO_DE_RISCO = 1;

export const TEXTO_DE_RISCO = [
	"O WhatsApp não autoriza este tipo de conexão.",
	"",
	"Conectar por QR Code usa o seu WhatsApp comum através de um programa que o WhatsApp não " +
		"reconhece. Se o WhatsApp identificar isso, ele bloqueia o número.",
	"",
	"Número bloqueado pelo WhatsApp não é recuperado — nem por nós, nem por você, nem abrindo " +
		"chamado. As conversas, os grupos e o histórico daquele número se perdem junto, e as " +
		"clientes que têm esse número salvo param de conseguir falar com a clínica.",
	"",
	"Nós reduzimos o risco: o número começa mandando 10 mensagens por dia e sobe aos poucos, com " +
		"intervalos irregulares entre uma e outra. Isso diminui a chance de bloqueio. Não elimina.",
	"",
	"A alternativa sem esse risco é o canal oficial da Meta, que cobra por conversa.",
	"",
	"Ao aceitar, você está dizendo que entendeu que pode perder este número.",
].join("\n");
