import { contemTermoSensivel } from "../privacy/terms";
import { aindaTemDadoPessoal, anonimizar } from "./anonimizar";
import { type ClasseDoAssunto, classificarAssunto } from "./assunto";

/**
 * Ler um export de conversa do WhatsApp e tirar dele o jeito de falar.
 *
 * Descrição de tom não é tom. A dona escreve "sou cordial e objetiva" e o
 * modelo produz um robô cordial e objetivo, que não é a atendente dela. O que
 * carrega o jeito de falar é o **exemplo**: a saudação que ela usa, o tamanho da
 * frase, e sobretudo como ela diz não — que é o que ninguém consegue descrever
 * num prompt.
 *
 * Tudo aqui é puro: sem relógio, sem rede, sem banco. O arquivo cru entra como
 * string e sai como pares anonimizados. **O cru nunca é gravado** — um export de
 * WhatsApp em disco é a agenda inteira da clínica em disco.
 */

export interface LinhaDaTranscricao {
	autor: string;
	texto: string;
}

/**
 * Os dois formatos que o WhatsApp exporta, e as variações de cada um.
 *
 * iOS abre com colchete e costuma cravar o segundo; Android usa hífen e às vezes
 * omite. O ano vem com dois ou quatro dígitos conforme o aparelho, e algumas
 * versões acrescentam AM/PM. O padrão é frouxo no que não importa — a data, que
 * ninguém lê depois — e exato no que importa: o autor e o texto.
 */
const CABECALHO =
	/^‎?\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:[APap]\.?[Mm]\.?)?\]?\s*(?:-\s*)?([^:]{1,60}?):\s?([\s\S]*)$/;

/**
 * O que o WhatsApp escreve sozinho, e que não é ninguém falando.
 *
 * Mídia vira uma linha sem conteúdo; mensagem apagada vira uma linha que mente
 * sobre ter havido conversa ali. As duas entrariam como exemplo de resposta
 * curta e ensinariam o agente a responder "imagem ocultada".
 */
const DO_SISTEMA =
	/^(‎)?(<?m[íi]dia oculta>?|imagem ocultada|v[íi]deo ocultado|[áa]udio ocultado|figurinha omitida|GIF omitido|documento omitido|sticker omitido|Esta mensagem foi apagada|Voc[êe] apagou esta mensagem|As mensagens e as chamadas s[ãa]o protegidas|Voc[êe] criou o grupo|Chamada de voz|Chamada de v[íi]deo|Liga[çc][ãa]o perdida|Videochamada perdida)/i;

/**
 * Lê o arquivo inteiro.
 *
 * Linha que não bate o cabeçalho **pertence à mensagem anterior**: é assim que
 * mensagem de vários parágrafos chega no export, e tratá-la como linha nova
 * produziria um autor chamado "porque" na metade das conversas.
 */
export function lerTranscricao(bruto: string): LinhaDaTranscricao[] {
	const linhas: LinhaDaTranscricao[] = [];

	for (const crua of bruto.split(/\r?\n/)) {
		const m = crua.match(CABECALHO);

		if (!m) {
			const anterior = linhas.at(-1);
			if (anterior && crua.trim()) anterior.texto = `${anterior.texto}\n${crua.trim()}`;
			continue;
		}

		const autor = (m[3] ?? "").replace(/‎/g, "").trim();
		const texto = (m[4] ?? "").replace(/‎/g, "").trim();

		if (!autor || !texto) continue;
		if (DO_SISTEMA.test(texto)) continue;

		linhas.push({ autor, texto });
	}

	return linhas;
}

export interface AutorNaTranscricao {
	nome: string;
	mensagens: number;
}

/**
 * Quem fala nesta conversa, do mais falante para o menos.
 *
 * A tela precisa disto porque **o arquivo não diz qual lado é a clínica**. Sem
 * alguém escolher, o agente aprenderia a falar como a cliente — e o erro
 * passaria despercebido, porque o resultado ainda seria um português razoável.
 */
export function autoresDe(linhas: readonly LinhaDaTranscricao[]): AutorNaTranscricao[] {
	const contagem = new Map<string, number>();
	for (const l of linhas) contagem.set(l.autor, (contagem.get(l.autor) ?? 0) + 1);

	return [...contagem.entries()]
		.map(([nome, mensagens]) => ({ nome, mensagens }))
		.sort((a, b) => b.mensagens - a.mensagens);
}

export interface ParDeDialogo {
	pergunta: string;
	resposta: string;
	classe: ClasseDoAssunto;
}

export interface ResultadoDaLeitura {
	pares: ParDeDialogo[];
	/** Quantos pares foram jogados fora, e por quê. A tela mostra o número. */
	descartados: { sensivel: number; dadoPessoal: number; curtos: number };
}

/**
 * Uma resposta curta demais não ensina nada.
 *
 * "ok", "👍", "sim" são metade de um export e produziriam um agente que responde
 * "ok" — que é pior que um agente sem exemplo nenhum.
 */
export const MIN_CHARS_DA_RESPOSTA = 15;

/** Muito longo é a atendente explicando um caso, não o jeito dela de responder. */
export const MAX_CHARS_DO_PAR = 700;

export interface OpcoesDoPareamento {
	/** Quem, no arquivo, é a clínica. Escolhido por gente, na tela. */
	autorDaClinica: string;
	/** Nomes do cadastro, para a anonimização pegar cliente citada no meio. */
	nomesDeClientes?: readonly string[];
}

/**
 * Junta as mensagens em pares pergunta/resposta.
 *
 * **Mensagens seguidas do mesmo lado colapsam numa só.** A atendente manda três
 * balões — "oi!", "temos sim", "quer que eu veja o horário?" — e isso é **uma**
 * resposta. Tratar cada balão como um exemplo ensinaria o agente a responder por
 * fragmentos soltos, que é o oposto do que ela faz.
 *
 * O descarte é generoso de propósito: sensível fora, dado pessoal remanescente
 * fora, curto ou longo demais fora. Exemplo ruim não é neutro — ele ensina.
 */
export function parearDialogos(
	linhas: readonly LinhaDaTranscricao[],
	opts: OpcoesDoPareamento,
): ResultadoDaLeitura {
	/**
	 * Duas listas, e a diferença entre elas é o que separa pegar "Oi Marina" de
	 * estragar "Setor Bueno": de quem fala aqui, procura-se cada parte do nome;
	 * do cadastro, só o nome inteiro.
	 */
	const quem = {
		interlocutores: autoresDe(linhas)
			.filter((a) => a.nome !== opts.autorDaClinica)
			.map((a) => a.nome),
		doCadastro: opts.nomesDeClientes ?? [],
	};

	const pares: ParDeDialogo[] = [];
	const descartados = { sensivel: 0, dadoPessoal: 0, curtos: 0 };

	let perguntaAberta: string[] = [];
	let respostaAberta: string[] = [];

	const fechar = () => {
		if (perguntaAberta.length === 0 || respostaAberta.length === 0) {
			perguntaAberta = [];
			respostaAberta = [];
			return;
		}

		const pergunta = anonimizar(perguntaAberta.join(" "), quem);
		const resposta = anonimizar(respostaAberta.join(" "), quem);

		perguntaAberta = [];
		respostaAberta = [];

		/**
		 * Sensível sai antes de tudo. Não é "guardar marcado como sensível": é
		 * não guardar. A regra 9 diz que nada vira recuperável sem passar pela
		 * classificação, e aqui a classificação diz não.
		 */
		if (contemTermoSensivel(pergunta) || contemTermoSensivel(resposta)) {
			descartados.sensivel++;
			return;
		}
		if (aindaTemDadoPessoal(pergunta) || aindaTemDadoPessoal(resposta)) {
			descartados.dadoPessoal++;
			return;
		}
		if (resposta.length < MIN_CHARS_DA_RESPOSTA || resposta.length > MAX_CHARS_DO_PAR) {
			descartados.curtos++;
			return;
		}

		pares.push({
			pergunta: pergunta.slice(0, MAX_CHARS_DO_PAR),
			resposta,
			/**
			 * A classe sai da **pergunta**, com a mesma função que decide em
			 * produção. Exemplo de assunto travado é o mais valioso do arquivo: é
			 * como ela diz "isso eu confirmo com a doutora" sem soar como robô.
			 */
			classe: classificarAssunto(pergunta).classe,
		});
	};

	for (const l of linhas) {
		const daClinica = l.autor === opts.autorDaClinica;

		if (daClinica) {
			respostaAberta.push(l.texto);
			continue;
		}

		/** A cliente voltou a falar: o par anterior está completo. */
		if (respostaAberta.length > 0) fechar();
		perguntaAberta.push(l.texto);
	}

	fechar();

	return { pares, descartados };
}

/**
 * Quantas conversas um pacote traz, e o tamanho do arquivo que entra.
 *
 * Moram aqui — no domínio — e não no adaptador que abre o zip, porque são regra
 * de produto: quantas conversas a análise aceita de uma vez, e a partir de que
 * tamanho o arquivo deixa de ser um export e passa a ser a pasta do celular.
 * O adaptador as respeita; a tela as mostra.
 *
 * A alternativa era o de sempre: a tela redefinir os números na mão, porque um
 * componente de navegador não pode importar `@pelevia/adapters`. Dois números
 * iguais por coincidência, e a tela recusando um arquivo que o servidor aceita
 * no dia em que um dos dois mudar.
 */
export const MAX_CONVERSAS_NO_PACOTE = 20;
export const MAX_BYTES_DO_PACOTE = 20 * 1024 * 1024;
