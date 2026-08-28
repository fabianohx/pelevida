import { montarPrompt, TRILHOS_DA_PLATAFORMA } from "../corpus/assemble";
import type { TrechoClassificado } from "../corpus/retrieve";
import type { ItemDaFila, ReviewVerdict } from "../engine/revisor";
import { VEREDICTO_VAZIO } from "../engine/revisor";
import {
	type AgenteEmExecucao,
	executarAgente,
	type PortasDoRuntime,
	type ResultadoDaExecucao,
	TETO_DE_TOKENS_PADRAO,
} from "./runtime";

/**
 * O gestor: o agente embutido que lê a noite antes de a clínica acordar.
 *
 * Ele entra **depois** da pontuação, sobre a fila inteira. A detecção continua
 * determinística porque agente barato erra a armadilha do pacote intensivo e
 * agente caro rodando por cliente toda noite custa mais que a mensalidade. Aqui
 * a fila já tem dezenas de linhas com números prontos, e o que falta é a coisa
 * que a régua não sabe fazer: julgar.
 *
 * Duas saídas, uma chamada:
 *
 * 1. **O veredicto sobre a fila** — o que sai, o que é a mesma pessoa duas
 *    vezes, em que ordem o resto entra, e o porquê de cada corte.
 * 2. **O relatório da clínica** — o que ele observou olhando os dados. É aqui
 *    que mora a ideia que ninguém programou: "as clientes que vieram por
 *    indicação voltam mais" não é uma regra que escrevemos, é uma coisa que se
 *    vê na fila e nos números daquela clínica.
 *
 * **A regra 12 é o tipo, não o prompt.** `ReviewVerdict` não tem campo capaz de
 * criar oportunidade nem de mexer num valor em reais, e `lerVeredicto` monta o
 * objeto campo a campo em vez de espalhar o JSON. Um modelo que responda
 * `{"add": [...], "valorCents": 900}` não é recusado — ele escreve num lugar
 * que não existe.
 *
 * **A fila vai por id, nunca por nome.** O gestor decide sobre `cli_9f21`, não
 * sobre a Ana. Não é economia de token: é que o nome não ajuda em nada a
 * julgar, e o que não é mandado ao modelo não vaza dele.
 */

export const ID_DO_GESTOR = "gestor";

/**
 * Quantas linhas da fila o gestor lê.
 *
 * A fila chega ordenada por valor esperado, e o Radar mostra cinco cards. Pedir
 * julgamento sobre a linha 200 é pagar token para reordenar o que ninguém vai
 * ver — e foi o que estourou o teto na primeira noite de verdade: 324 linhas
 * viraram 36 mil tokens de entrada e uma resposta cortada no meio.
 *
 * Quarenta dá folga de oito para um: o revisor pode suprimir sete de cada oito
 * e ainda sobra Radar cheio. O que fica de fora mantém a ordem original atrás,
 * que é exatamente o que `aplicarRevisao` já faz com o que ele não menciona.
 */
export const MAX_FILA_DO_GESTOR = 40;

const PREAMBULO = `Você é o gestor de uma clínica de estética. Toda madrugada você recebe a fila de
oportunidades que o sistema detectou e pontuou, e faz duas coisas.

Primeira: revisa a fila. Você tira o que não faz sentido, junta o que é a mesma
pessoa aparecendo duas vezes, e diz em que ordem o resto deveria ser tratado.
Você não cria oportunidade e não mexe em nenhum valor em reais — esses números
saíram de uma conta, e a conta está certa. O que você tem e a conta não tem é
contexto: o que está escrito no acervo da clínica, e o que dá para ver olhando a
fila inteira de uma vez.

Segunda: escreve o relatório do dia para a dona da clínica. Não é resumo da
fila — ela já vê a fila. É o que **você** notou nos números que ela não pediu
para ninguém olhar. Um padrão, uma coisa fora do lugar, uma pergunta que os
dados levantam. Se não notou nada que preste, diga isso; relatório de
preenchimento é pior que relatório nenhum.`;

/**
 * Os trilhos do gestor, somados aos da plataforma.
 *
 * Repetem no texto o que o tipo já impede. A repetição não é a defesa — o tipo
 * é — mas um modelo que não tenta escrever num campo inexistente gasta os
 * tokens dele numa coisa útil.
 */
export const TRILHOS_DO_GESTOR: readonly string[] = [
	"Só cite ids que estão na fila que você recebeu. Id inventado é descartado e registrado como erro seu.",
	"Em enrich, só escreva o que a fila NÃO diz. Repetir dias sem vir, valor ou espécie é ruído: a tela já mostra esses números ao lado da sua nota. Sem nada novo a acrescentar, deixe a lista vazia.",
	"Não crie oportunidade. Você só tira, junta, reordena e anota.",
	"Não altere nenhum valor em reais nem nenhuma probabilidade. Eles vieram de uma conta.",
	"No relatório, todo número que você citar tem que estar nos dados que recebeu. Não estime.",
	"Responda somente com o JSON descrito. Nada antes, nada depois.",
];

const FORMATO = `Responda com um único objeto JSON:

{
  "suppress": [{"id": "...", "reason": "por que sai, em uma frase"}],
  "merge":    [{"keep": "...", "drop": ["..."], "reason": "por que é a mesma pessoa"}],
  "order":    ["id", "id", "..."],
  "enrich":   [{"id": "...", "note": "o que a fila NÃO diz sobre este caso"}],
  "relatorio": "o que você notou, em português, para a dona da clínica"
}

Toda chave é obrigatória. Lista vazia é resposta legítima e frequente.

A lista "enrich" é a mais rara das quatro: a tela já mostra dias sem vir, valor e
espécie ao lado da sua nota, então repeti-los deixa o cartão dizendo a mesma
coisa duas vezes. Ela existe para o que só o acervo sabe — que a cliente avisou
que está viajando, que o equipamento daquele procedimento está em manutenção.`;

export interface ContextoDoGestor {
	/** A fila já pontuada e ordenada por valor esperado. */
	fila: readonly ItemDaFila[];
	/** O que a clínica escreveu sobre si. Vazio é legítimo. */
	promptMestre: string;
	/** Trechos do acervo. Já passaram pelo filtro de privacidade. */
	trechos: readonly TrechoClassificado[];
	/** Quantas noites a clínica já rodou. Uma clínica nova tem pouca base. */
	noitesRodadas: number;
}

/**
 * A fila, em texto.
 *
 * Uma linha por item, com o id primeiro porque é a única coisa que o modelo
 * pode devolver. Os centavos viram reais aqui e não no prompt do modelo: pedir
 * a ele que divida por cem é pedir uma conta que às vezes sai errada, sobre um
 * número que ele nem deveria estar manipulando.
 */
export function filaEmTexto(fila: readonly ItemDaFila[]): string {
	if (fila.length === 0) return "(a fila está vazia)";

	return fila
		.map((i) => {
			const reais = (i.valorEsperadoCents / 100).toFixed(2);
			const chance = Math.round(i.probabilidade * 100);
			const base = i.baseadoEmDadoLocal ? "dado da clínica" : "palpite da indústria";
			return (
				`${i.id} | espécie: ${i.especie} | cliente: ${i.clientId} | ` +
				`valor esperado: R$ ${reais} | chance: ${chance}% (${base})\n` +
				`  ${i.explicacao}`
			);
		})
		.join("\n");
}

/** As linhas que valem julgamento. O resto segue atrás, na ordem em que veio. */
export function filaParaOGestor(fila: readonly ItemDaFila[]): readonly ItemDaFila[] {
	return fila.slice(0, MAX_FILA_DO_GESTOR);
}

export function pedidoDoGestor(ctx: ContextoDoGestor): string {
	const base =
		ctx.noitesRodadas < 30
			? `Esta clínica rodou ${ctx.noitesRodadas} noites. A base histórica é curta, então ` +
				"desconfie de padrão que apareça uma vez só."
			: `Esta clínica rodou ${ctx.noitesRodadas} noites.`;

	const lidas = filaParaOGestor(ctx.fila);
	const resto =
		ctx.fila.length > lidas.length
			? ` Outras ${ctx.fila.length - lidas.length} ficaram de fora por valor menor; ` +
				"elas seguem na ordem em que vieram."
			: "";

	return `${base}\n\nA fila de hoje, ${lidas.length} ${lidas.length === 1 ? "linha" : "linhas"} das mais valiosas.${resto}\n\n${filaEmTexto(lidas)}\n\n${FORMATO}`;
}

export function systemDoGestor(ctx: ContextoDoGestor): string {
	return montarPrompt({
		preambulo: PREAMBULO,
		promptMestre: ctx.promptMestre,
		/**
		 * O gestor é embutido: o prompt dele é nosso e mora no código, não numa
		 * linha que a clínica edita. Decisão 10 — prompt não concede autonomia, e
		 * o agente que julga a fila inteira é o último onde isso poderia afrouxar.
		 */
		promptDoAgente: "",
		trechos: ctx.trechos,
		trilhos: [...TRILHOS_DA_PLATAFORMA, ...TRILHOS_DO_GESTOR],
	});
}

export interface LeituraDoGestor {
	veredicto: ReviewVerdict;
	relatorio: string;
	/** O que veio na resposta e não coube em lugar nenhum. Vai para o log. */
	ignorado: string[];
}

/** Nada aproveitável. Não é erro: é a noite em que o modelo não ajudou. */
export const LEITURA_VAZIA: LeituraDoGestor = {
	veredicto: VEREDICTO_VAZIO,
	relatorio: "",
	ignorado: [],
};

function texto(v: unknown): string {
	return typeof v === "string" ? v.trim() : "";
}

function lista(v: unknown): unknown[] {
	return Array.isArray(v) ? v : [];
}

/**
 * O JSON dentro da resposta.
 *
 * Os trilhos pedem "nada antes, nada depois" e a maioria das respostas obedece.
 * As que não obedecem vêm com uma frase de cortesia ou uma cerca de markdown, e
 * jogar a noite fora por causa disso seria caro. Recortar do primeiro `{` ao
 * último `}` cobre os dois casos sem precisar entender qual deles é.
 */
function recortarJson(bruto: string): unknown {
	const inicio = bruto.indexOf("{");
	const fim = bruto.lastIndexOf("}");
	if (inicio < 0 || fim <= inicio) return null;
	try {
		return JSON.parse(bruto.slice(inicio, fim + 1));
	} catch {
		return null;
	}
}

/**
 * Da resposta do modelo para o veredicto.
 *
 * Monta campo a campo **de propósito**. Espalhar o JSON parseado dentro de um
 * `ReviewVerdict` compilaria — o tipo não sobrevive ao `JSON.parse` — e deixaria
 * passar qualquer chave que o modelo inventasse. A regra 12 vira código exatamente
 * nesta função e em nenhuma outra.
 */
export function lerVeredicto(bruto: string): LeituraDoGestor {
	const cru = recortarJson(bruto);
	if (cru === null || typeof cru !== "object") {
		return { ...LEITURA_VAZIA, ignorado: ["a resposta não continha JSON"] };
	}

	const o = cru as Record<string, unknown>;
	const ignorado: string[] = [];

	const conhecidas = new Set(["suppress", "merge", "order", "enrich", "relatorio"]);
	for (const chave of Object.keys(o)) {
		if (!conhecidas.has(chave)) ignorado.push(chave);
	}

	const suppress = lista(o.suppress)
		.map((v) => v as Record<string, unknown>)
		.map((v) => ({ id: texto(v?.id), reason: texto(v?.reason) }))
		.filter((v) => v.id !== "");

	const merge = lista(o.merge)
		.map((v) => v as Record<string, unknown>)
		.map((v) => ({
			keep: texto(v?.keep),
			drop: lista(v?.drop).map(texto).filter(Boolean),
			reason: texto(v?.reason),
		}))
		.filter((v) => v.keep !== "" && v.drop.length > 0);

	const order = lista(o.order).map(texto).filter(Boolean);

	const enrich = lista(o.enrich)
		.map((v) => v as Record<string, unknown>)
		.map((v) => ({ id: texto(v?.id), note: texto(v?.note) }))
		.filter((v) => v.id !== "" && v.note !== "");

	return {
		veredicto: { suppress, merge, order, enrich },
		relatorio: texto(o.relatorio),
		ignorado,
	};
}

export interface ResultadoDoGestor extends LeituraDoGestor {
	execucao: ResultadoDaExecucao;
}

/**
 * Roda o gestor.
 *
 * Passa por `executarAgente` como qualquer outro agente — e é aí que ele herda
 * o teto por execução, o teto mensal da clínica e o registro. Um caminho
 * próprio para o agente embutido seria um caminho sem esses três.
 *
 * `capacidades: []` porque o gestor não chama ferramenta nenhuma: ele recebe a
 * fila e responde. Agente que não precisa de ferramenta e recebe uma é
 * superfície de graça.
 */
export async function rodarGestor(
	ctx: ContextoDoGestor,
	model: string,
	portas: PortasDoRuntime,
	tokenBudget = TETO_DE_TOKENS_PADRAO,
): Promise<ResultadoDoGestor> {
	const agente: AgenteEmExecucao = {
		id: ID_DO_GESTOR,
		proveniencia: "builtin",
		nome: "Gestor",
		prompt: "",
		model,
		tokenBudget,
		capacidades: [],
	};

	const execucao = await executarAgente(
		agente,
		systemDoGestor(ctx),
		[{ role: "user", content: pedidoDoGestor(ctx) }],
		portas,
	);

	/**
	 * Execução que não terminou bem não tem veredicto. A varredura segue com a
	 * fila como ela estava — o revisor é um passo, não uma dependência, e um
	 * motor que não roda sem o modelo é um motor que para quando o fornecedor
	 * pisca.
	 */
	if (execucao.outcome !== "ok") return { ...LEITURA_VAZIA, execucao };

	return { ...lerVeredicto(execucao.texto), execucao };
}
