import { dividirEmTrechos, type Trecho } from "./chunk";
import { type Classificacao, classificar, deveQuarentenar } from "./classify";

/**
 * O caminho de uma fonte até ficar recuperável.
 *
 * ```
 * pending ──▶ fetching ──▶ classified ──▶ indexed
 *                │              │
 *                ▼              ▼
 *              failed      quarantined
 * ```
 *
 * **Não existe caminho de `fetching` para `indexed`.** Não é uma convenção: a
 * função que indexa exige um valor `Classificacao`, e o único jeito de obter um
 * é chamando o classificador. O tipo é a garantia — um `if` esquecido não
 * compila.
 *
 * A orquestração mora em `packages/core` e recebe o banco por porta, para poder
 * ser testada sem infraestrutura e sem violar a regra 1.
 */

/**
 * Os estados, como lista antes de virar tipo.
 *
 * Lista e não união escrita à mão porque o enum `ingest_state` no Postgres tem
 * que dizer exatamente isto, e uma união de tipo não pode ser comparada com o
 * banco em tempo de execução. Com a lista, `corpus.integration.test.ts` compara
 * as duas e a divergência fica vermelha.
 *
 * Isso não é hipotético: a tela vivia com `"indexing" | "ready"`, que nunca
 * existiram no banco. O `Record<Estado, string>` dava a impressão de exaustivo
 * enquanto o rótulo saía vazio para todo estado real.
 */
export const ESTADOS_DE_INGESTAO = [
	"pending",
	"fetching",
	"classified",
	"indexed",
	"quarantined",
	"failed",
] as const;

export type EstadoIngestao = (typeof ESTADOS_DE_INGESTAO)[number];

/**
 * Os estados em que o worker já está com a fonte na mão.
 *
 * Uma lista, e uma só, porque tem dois leitores que precisam concordar: a tela,
 * que desabilita o botão de reler, e o repositório, que recusa reenfileirar.
 * Divergindo, o botão fica clicável e a segunda leitura atropela a primeira no
 * meio da troca de trechos.
 */
export const ESTADOS_EM_ANDAMENTO = [
	"fetching",
	"classified",
] as const satisfies readonly EstadoIngestao[];

/** Idem, e pelo mesmo motivo: `privacy_class` no banco tem que ser isto. */
export const CLASSES_DE_PRIVACIDADE = ["public", "sensitive", "unclassified"] as const;

export type ClassePrivacidade = (typeof CLASSES_DE_PRIVACIDADE)[number];

export interface FonteParaIngerir {
	id: string;
	kind: "prompt" | "link" | "document" | "faq";
	title: string;
	/** URL do link ou chave do documento. `prompt` não tem. */
	locator: string | null;
	/** Corpo já em mãos, para `prompt`. */
	body: string | null;
}

export interface TrechoIndexavel extends Trecho {
	privacy: Classificacao["privacy"];
}

/** O que a orquestração precisa do mundo. Nada além disso. */
export interface PortasDeIngestao {
	/** Baixa o link ou lê o documento do object storage. */
	buscar(locator: string): Promise<{ texto: string; bytes: number }>;
	/** Nomes das clientes, para o cruzamento. Uma vez por execução. */
	nomesDeClientes(): Promise<readonly string[]>;
	/**
	 * Troca **todos** os trechos da fonte, atomicamente.
	 *
	 * Substituir em vez de acrescentar, e numa transação: reingerir um
	 * documento que encolheu deixaria trechos velhos recuperáveis, e uma falha
	 * no meio deixaria metade de cada versão.
	 */
	substituirTrechos(sourceId: string, trechos: TrechoIndexavel[]): Promise<void>;
	/** Grava o estado e, quando houver, o motivo. */
	marcarEstado(
		sourceId: string,
		estado: EstadoIngestao,
		dados?: { privacy?: Classificacao["privacy"]; detalhe?: string; bytes?: number },
	): Promise<void>;
}

export interface ResultadoIngestao {
	estado: EstadoIngestao;
	privacy?: Classificacao["privacy"];
	trechos: number;
	/** Em português de clínica. Vai para `state_detail` e para a tela. */
	motivo: string;
}

/**
 * As espécies cujo texto já veio junto, e que portanto não têm o que buscar.
 *
 * `prompt` é o que a clínica colou; `faq` é o par que ela escreveu. As outras
 * duas moram fora — uma URL, um arquivo no armazenamento — e precisam de rede.
 *
 * A distinção é essa e não outra: a lista diz **onde o texto está**, não o que
 * ele significa. Escrita como `kind === "prompt"`, ela mandava a FAQ procurar um
 * endereço que ela nunca teve e falhar com "Fonte sem endereço".
 */
const TRAZ_O_PROPRIO_TEXTO: ReadonlyArray<FonteParaIngerir["kind"]> = ["prompt", "faq"];

export async function ingerir(
	fonte: FonteParaIngerir,
	portas: PortasDeIngestao,
	opts: { maxChars?: number } = {},
): Promise<ResultadoIngestao> {
	await portas.marcarEstado(fonte.id, "fetching");

	let texto: string;
	let bytes = 0;
	try {
		if (TRAZ_O_PROPRIO_TEXTO.includes(fonte.kind)) {
			texto = fonte.body ?? "";
			bytes = texto.length;
		} else {
			if (!fonte.locator) throw new Error("Fonte sem endereço.");
			const r = await portas.buscar(fonte.locator);
			texto = r.texto;
			bytes = r.bytes;
		}
	} catch (e) {
		const motivo = `Não foi possível ler a fonte: ${mensagemLimpa(e)}`;
		await portas.marcarEstado(fonte.id, "failed", { detalhe: motivo });
		return { estado: "failed", trechos: 0, motivo };
	}

	if (!texto.trim()) {
		const motivo = "A fonte está vazia, ou o arquivo não tem texto extraível.";
		await portas.marcarEstado(fonte.id, "quarantined", { detalhe: motivo });
		return { estado: "quarantined", trechos: 0, motivo };
	}

	// A classificação acontece aqui, e o que ela devolve é a única chave para
	// os passos seguintes.
	const classe = classificar(texto, { nomesDeClientes: await portas.nomesDeClientes() });
	await portas.marcarEstado(fonte.id, "classified", { privacy: classe.privacy, bytes });

	if (deveQuarentenar(classe)) {
		const motivo =
			`${classe.motivo} São ${classe.evidencia.length} ocorrências — ` +
			"o documento inteiro ficou de fora, em vez de virar trechos que ninguém audita.";
		await portas.marcarEstado(fonte.id, "quarantined", { detalhe: motivo });
		return { estado: "quarantined", privacy: classe.privacy, trechos: 0, motivo };
	}

	const trechos = dividirEmTrechos(texto, opts).map((t) => ({ ...t, privacy: classe.privacy }));
	await portas.substituirTrechos(fonte.id, trechos);
	await portas.marcarEstado(fonte.id, "indexed", {
		privacy: classe.privacy,
		detalhe: classe.motivo,
	});

	return {
		estado: "indexed",
		privacy: classe.privacy,
		trechos: trechos.length,
		motivo: classe.motivo,
	};
}

/** Mensagem de erro sem stack e sem caminho de arquivo. A clínica lê isto. */
function mensagemLimpa(e: unknown): string {
	const m = e instanceof Error ? e.message : String(e);
	return m.split("\n")[0]?.slice(0, 140) ?? "erro desconhecido";
}
