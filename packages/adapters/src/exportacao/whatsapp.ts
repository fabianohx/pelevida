import { MAX_CONVERSAS_NO_PACOTE } from "@pelevia/core";
import { unzipSync } from "fflate";

/**
 * As conversas dentro de um export do WhatsApp.
 *
 * Exportar uma conversa no celular produz um `.zip`: dentro dele vai o histórico
 * em texto e, se a pessoa escolheu incluir, as mídias. Até aqui a tela pedia o
 * `.txt` de dentro — o que obriga a dona a descompactar cada conversa à mão
 * antes de subir, e é justamente o passo que faz alguém desistir de subir vinte.
 *
 * **Só o texto sai daqui.** Foto, áudio e vídeo de uma conversa de clínica são o
 * material mais sensível que existe neste produto, e o jeito de falar de alguém
 * não está neles. Eles não são lidos, não são gravados e não são contados: o
 * `unzipSync` devolve o arquivo inteiro em memória e nós escolhemos o que olhar.
 *
 * Nada aqui vai a disco. O zip chega em memória, vira texto e morre com o
 * request — a mesma regra que já valia para o `.txt` cru, pelo mesmo motivo: um
 * export de WhatsApp no disco é a agenda da clínica no disco.
 */

export interface ConversaDoPacote {
	/** O nome do arquivo dentro do zip. É o que a tela mostra para a dona escolher. */
	nome: string;
	texto: string;
}

/**
 * O maior texto que vale a pena ler, por conversa.
 *
 * Um megabyte de conversa são dezenas de milhares de mensagens — mais do que
 * qualquer atendente escreve para uma cliente só, e sinal de que o arquivo é
 * outra coisa. Cortar aqui protege a memória do processo antes de o parser ver
 * a primeira linha.
 */
export const MAX_BYTES_POR_CONVERSA = 1024 * 1024;

/**
 * O que conta como histórico de conversa.
 *
 * O iOS exporta `_chat.txt`; o Android, `Conversa do WhatsApp com Fulano.txt`.
 * Em vez de casar com os dois nomes — que mudam com o idioma do aparelho — a
 * regra é a extensão, que não muda.
 */
function ehTexto(nome: string): boolean {
	return nome.toLowerCase().endsWith(".txt");
}

/**
 * Arquivo que o zip carrega e que não é conteúdo.
 *
 * `__MACOSX/` é a pasta de metadados que o Finder acrescenta ao compactar, e
 * dentro dela vai um `._algo.txt` para cada arquivo de verdade. Sem esta linha, a
 * tela oferece cada conversa duas vezes — uma delas ilegível.
 */
function ehLixo(nome: string): boolean {
	const base = nome.split("/").pop() ?? "";
	return nome.startsWith("__MACOSX/") || base.startsWith("._") || base.startsWith(".");
}

export function conversasDoZip(bytes: Uint8Array): ConversaDoPacote[] {
	const dentro = unzipSync(bytes, {
		/**
		 * O filtro roda **antes** de descompactar, e é o que impede um zip de
		 * fotos de virar memória. `unzipSync` só materializa o que passa aqui.
		 */
		filter: (f) => ehTexto(f.name) && !ehLixo(f.name) && f.originalSize <= MAX_BYTES_POR_CONVERSA,
	});

	const decodificador = new TextDecoder("utf-8");

	return (
		Object.entries(dentro)
			.map(([nome, conteudo]) => ({ nome, texto: decodificador.decode(conteudo) }))
			/** Ordem estável: o zip não promete nenhuma, e a tela numera o que mostra. */
			.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
			.slice(0, MAX_CONVERSAS_NO_PACOTE)
	);
}
