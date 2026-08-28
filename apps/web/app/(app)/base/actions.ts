"use server";

import { randomUUID } from "node:crypto";
import { RECUSADOS, tipoDe } from "@pelevia/adapters";
import { comClinica } from "@pelevia/app-kit";
import { validarFaq } from "@pelevia/core";
import { criarFonte, marcarParaReindexar } from "@pelevia/tenancy";
import { revalidatePath } from "next/cache";
import { arquivos } from "../../../lib/arquivos";

/**
 * De qual camada é esta fonte.
 *
 * Vazio é a **camada da clínica**, que todo agente herda; preenchido é a camada
 * privada de um agente, que soma. É o mesmo formulário nos dois lugares — em
 * `/base` sem o campo escondido, na seção Conhecimento de um agente com ele.
 * Duas cópias das ações divergiriam, e a que divergisse seria a que ninguém
 * abre.
 */
function camada(form: FormData): { agentId: string | null; caminho: string } {
	const agentId = String(form.get("agentId") ?? "").trim() || null;
	return { agentId, caminho: agentId ? `/agentes/${agentId}/conhecimento` : "/base" };
}

export interface Resposta {
	erro?: string;
	feito?: string;
}

/**
 * Põe a fonte de volta na fila.
 *
 * **Uma ação, e os trechos antigos ficam.** O agente continua sabendo do
 * documento enquanto a releitura roda; apagar antes daria uma janela em que ele
 * responde sem aquilo e ninguém liga os dois fatos.
 */
export async function reindexar(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const id = String(form.get("sourceId") ?? "");
	if (!id) return { erro: "Fonte não informada." };

	const marcada = await comClinica("corpus.write", (tx) => marcarParaReindexar(tx, id));
	revalidatePath(camada(form).caminho);

	return marcada
		? { feito: "Na fila para reler." }
		: { erro: "Esta fonte já está sendo lida agora." };
}

/**
 * Cadastra um link no acervo.
 *
 * A fonte entra em `pending` e **não é lida aqui**. Baixar o link dentro da
 * ação prenderia o request pelo tempo do servidor do outro lado responder, e
 * um link lento viraria uma tela travada. Quem lê é o worker do acervo.
 *
 * A validação do endereço acontece duas vezes de propósito: aqui, para a
 * pessoa ver o erro na hora; e no worker, que é quem de fato abre a conexão e
 * onde a trava contra endereço interno tem que estar. Validar só na tela seria
 * validar no lado que o atacante controla.
 */
export async function adicionarLink(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const url = String(form.get("url") ?? "").trim();
	const titulo = String(form.get("titulo") ?? "").trim();

	if (!url) return { erro: "Cole o endereço da página." };
	if (!titulo) return { erro: "Dê um nome para saber o que é depois." };

	let endereco: URL;
	try {
		endereco = new URL(url);
	} catch {
		return { erro: "Endereço inválido. Comece com https://" };
	}
	if (endereco.protocol !== "http:" && endereco.protocol !== "https:") {
		return { erro: "Só endereço http ou https." };
	}

	const { agentId, caminho } = camada(form);
	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, { especie: "link", titulo, localizador: endereco.toString(), agentId }),
	);
	revalidatePath(caminho);

	return { feito: "Na fila. A leitura começa em alguns segundos." };
}

/**
 * Grava ou substitui o prompt-mestre.
 *
 * Também entra em `pending`: texto colado pela clínica é um caminho novo até o
 * modelo, e a regra 9 não abre exceção por ser curto. O classificador roda
 * nele como roda em qualquer documento.
 */
export async function salvarPrompt(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const corpo = String(form.get("corpo") ?? "").trim();
	if (!corpo) return { erro: "Escreva alguma coisa." };

	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, { especie: "prompt", titulo: "Prompt-mestre", corpo }),
	);
	revalidatePath("/base");

	return { feito: "Na fila. Vai valer assim que for lido." };
}

/**
 * Quanto arquivo cabe.
 *
 * Vinte megas segura protocolo, tabela de preço e manual de equipamento. O que
 * passa disso é digitalização de página inteira em imagem, que não tem texto
 * para extrair e viraria uma fonte em quarentena depois de a clínica esperar o
 * upload inteiro.
 */
/**
 * Não exportado, e não é estilo: um arquivo `"use server"` só pode exportar
 * função async. Exportar a constante compila, passa no lint e derruba a página
 * em tempo de execução — o typecheck não conhece essa regra do Next.
 */
const MAX_BYTES = 20 * 1024 * 1024;

/** Extensão pela qual o worker descobre como ler. É por isso que ela vai na chave. */
const EXTENSAO: Record<string, string> = {
	"application/pdf": "pdf",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
	"text/plain": "txt",
	"text/markdown": "md",
};

/**
 * Sobe um documento para o acervo.
 *
 * O arquivo vai para o armazenamento e a fonte entra em `pending`. **O texto
 * não é extraído aqui**, pelo mesmo motivo do link: um PDF de duzentas páginas
 * dentro da ação prenderia o request, e a extração é trabalho de worker.
 *
 * O tipo é conferido pelo mime **e** pela extensão que gravamos na chave. O
 * mime vem do navegador e é palpite dele; a extensão é nossa, derivada do mime
 * que aceitamos. Um arquivo cujo mime mente vira falha de leitura no worker,
 * com motivo na tela — nunca um trecho recuperável que ninguém classificou.
 */
export async function enviarDocumento(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const arquivo = form.get("arquivo");
	const titulo = String(form.get("titulo") ?? "").trim();

	if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Escolha um arquivo." };
	if (!titulo) return { erro: "Dê um nome para saber o que é depois." };
	if (arquivo.size > MAX_BYTES) {
		return {
			erro: `O arquivo tem ${Math.round(arquivo.size / 1024 / 1024)} MB. O limite é 20 MB.`,
		};
	}

	const recusa = RECUSADOS[arquivo.type];
	if (recusa !== undefined) return { erro: recusa };

	const extensao = EXTENSAO[arquivo.type];
	if (tipoDe(arquivo.type) === null || extensao === undefined) {
		return { erro: "Aceito PDF, Word (.docx), texto e markdown." };
	}

	/**
	 * A chave não carrega o nome do arquivo. Chave vaza — aparece em log, em URL,
	 * em mensagem de erro — e "anamnese-maria-silva.pdf" é o nome de uma pessoa
	 * num lugar que não tem isolamento de clínica.
	 */
	const chave = `acervo/${randomUUID()}.${extensao}`;
	await arquivos().gravar(chave, new Uint8Array(await arquivo.arrayBuffer()), arquivo.type);

	const { agentId, caminho } = camada(form);
	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, { especie: "document", titulo, localizador: chave, agentId }),
	);
	revalidatePath(caminho);

	return { feito: "No armazenamento. A leitura começa em alguns segundos." };
}

/**
 * Cadastra uma pergunta frequente.
 *
 * O caminho mais curto entre "a dona sabe a resposta" e "o agente responde". Não
 * há arquivo para ler nem endereço para buscar: o texto já chegou, e por isso a
 * fonte nasce com `body` preenchido, como o prompt colado.
 *
 * **Ela entra em `pending` como qualquer outra**, e não porque falte confiança
 * na dona: é a regra 9. O que ela digitou passa pelo classificador antes de
 * virar recuperável — e uma FAQ com "a cliente da mastopexia pergunta se pode
 * malhar" é exatamente o caso que a classificação existe para pegar.
 */
export async function adicionarFaq(_anterior: Resposta, form: FormData): Promise<Resposta> {
	const validada = validarFaq({
		pergunta: String(form.get("pergunta") ?? ""),
		resposta: String(form.get("resposta") ?? ""),
	});

	if (!validada.ok) return { erro: validada.recado };

	const { agentId, caminho } = camada(form);
	await comClinica("corpus.write", (tx) =>
		criarFonte(tx, {
			especie: "faq",
			titulo: validada.titulo,
			corpo: validada.corpo,
			agentId,
		}),
	);

	revalidatePath(caminho);
	return { feito: "Cadastrada. O agente passa a usar assim que for lida." };
}
