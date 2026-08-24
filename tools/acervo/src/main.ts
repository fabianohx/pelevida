import { buscadorDoAcervo, buscadorWeb, discoLocal, embedderPadrao } from "@pelevia/adapters";
import { ingerir } from "@pelevia/core";
import { clinicasParaVarrer, fontesNaFila, portasDeIngestao, withTenant } from "@pelevia/tenancy";

/**
 * O worker do acervo: pega o que está `pending` e leva até `indexed`.
 *
 * É o pedaço que faltava entre a tela e o motor. A Base de IA sabia cadastrar
 * uma fonte e marcar "ler de novo"; nada nunca lia. O documento entrava e
 * ficava parado — a fila existia sem consumidor.
 *
 * Processo separado do app de propósito. Ingerir é lento (rede, corte,
 * vetorização) e um documento grande dentro do ciclo de request prenderia o
 * servidor que atende as telas. Aqui, a demora é do worker.
 *
 * Como subir:
 *
 *     set -a; . ./.env.dev; set +a
 *     pnpm --filter @pelevia/acervo start
 */

/** De quanto em quanto acorda. Curto porque a pessoa está olhando a tela. */
const INTERVALO_MS = Number(process.env.ACERVO_INTERVALO_MS ?? 10_000);

/**
 * Quantas fontes por clínica por rodada.
 *
 * Baixo de propósito: uma clínica que cadastrou trezentos links não pode
 * segurar a vez das outras. O que sobra fica na fila e sai na rodada seguinte.
 */
const LOTE = Number(process.env.ACERVO_LOTE ?? 5);

/**
 * O buscador atende as duas espécies que têm endereço.
 *
 * `link` é rede, `document` é o armazenamento. Antes só havia o primeiro, e
 * documento subido pela clínica ficava `pending` para sempre — a fila tinha
 * consumidor, e o consumidor não sabia ler metade do que entrava.
 *
 * O armazenamento é o mesmo do `apps/web`, e a raiz vem da mesma variável: dois
 * caminhos diferentes fariam a tela gravar num lugar e o worker procurar noutro,
 * com o sintoma de "o arquivo não está mais no armazenamento" logo depois de o
 * upload dizer que deu certo.
 */
const buscar = buscadorDoAcervo({
	web: buscadorWeb(),
	store: discoLocal({ raiz: process.env.STORAGE_DIR ?? ".arquivos" }),
});

/**
 * O embedder é montado **uma vez**, e a falta dele não derruba o worker.
 *
 * Sem chave configurada a ingestão continua: o trecho entra sem vetor e é
 * recuperável por busca textual. Pior é melhor que ausente, e é a mesma escolha
 * que `portasDeIngestao` já faz quando o fornecedor cai no meio.
 */
const embedder = (() => {
	try {
		return embedderPadrao();
	} catch (e) {
		console.warn(`[acervo] sem embedding: ${e instanceof Error ? e.message : e}`);
		console.warn("[acervo] a ingestão continua; a recuperação fica só por texto");
		return null;
	}
})();

const vetorizar = embedder
	? async (textos: string[]) => ({
			vetores: await embedder.embed(textos),
			modelo: embedder.model,
		})
	: undefined;

async function umaClinica(tenantId: string): Promise<number> {
	/**
	 * Uma transação por fonte, e não uma por clínica.
	 *
	 * `for update skip locked` só protege enquanto a transação está aberta;
	 * segurar todas as fontes numa transação só faria uma rede lenta travar a
	 * fila inteira. Uma por fonte também significa que uma que falha não
	 * desfaz as que já entraram.
	 */
	const fila = await withTenant(tenantId, (tx) => fontesNaFila(tx, LOTE));
	if (fila.length === 0) return 0;

	let feitas = 0;
	for (const f of fila) {
		await withTenant(tenantId, async (tx) => {
			const r = await ingerir(f, portasDeIngestao(tx, { buscar, vetorizar }));
			console.log(`[acervo] ${tenantId} · ${f.title} → ${r.estado} (${r.trechos} trechos)`);
		});
		feitas++;
	}
	return feitas;
}

async function umaRodada(): Promise<void> {
	const clinicas = await clinicasParaVarrer();

	for (const c of clinicas) {
		try {
			await umaClinica(c.tenantId);
		} catch (e) {
			/**
			 * Uma clínica fora não derruba as outras. É o mesmo motivo do
			 * disjuntor por datasource: um shard morto tem que ser o problema
			 * dele.
			 */
			console.error(`[acervo] ${c.tenantId} falhou:`, e instanceof Error ? e.message : e);
		}
	}
}

async function principal(): Promise<void> {
	console.log(`[acervo] de pé, acordando a cada ${INTERVALO_MS / 1000}s`);

	for (;;) {
		try {
			await umaRodada();
		} catch (e) {
			console.error("[acervo] rodada falhou:", e instanceof Error ? e.message : e);
		}
		await new Promise((r) => setTimeout(r, INTERVALO_MS));
	}
}

/** `--uma-vez` para rodar uma rodada e sair. É o que o teste manual usa. */
if (process.argv.includes("--uma-vez")) {
	await umaRodada();
	process.exit(0);
}

principal().catch((e) => {
	console.error("[acervo] caiu:", e);
	process.exit(1);
});
