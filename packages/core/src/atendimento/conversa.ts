import type { MensagemDeTurno } from "@pelevia/ports";
import type { RegraDoAgente } from "../agents/regras";
import {
	type ExemploDeEstilo,
	type LembrancaDaCliente,
	montarPrompt,
	TRILHOS_DA_PLATAFORMA,
} from "../corpus/assemble";
import type { TrechoPublico } from "../corpus/retrieve";
import type { Autonomia } from "../engine/guarda-corpo";
import { limparParaPrompt } from "../privacy/prompt";
import { type Assunto, classificarAssunto } from "./assunto";
import type { MensagemGravada } from "./memoria";
import { PREAMBULO_DO_ATENDIMENTO, TRILHOS_DO_ATENDIMENTO } from "./preambulo";

/**
 * A costura da conversa, e nada além dela.
 *
 * A função é **pura**: sem relógio, sem rede, sem banco. Mesma conversa, mesmo
 * prompt — o que a torna testável e o que permite, num incidente, reproduzir
 * exatamente o que o modelo recebeu.
 *
 * Ela decide duas coisas e para: se o modelo vai ser chamado, e o que ele vê se
 * for. Quem grava, quem resume, quem confere a saída e quem envia são outros —
 * e a divisão importa, porque resumir e responder acontecem em momentos
 * diferentes e com modelos diferentes.
 */

/** O que a cliente digitou é entrada não confiável, e é cortado como tal. */
export const MAX_CHARS_DA_CLIENTE = 1000;

export interface EntradaDaConversa {
	/** O que a cliente acabou de escrever, cru. É a última da `janela`. */
	mensagem: string;
	/**
	 * O que vai literal ao modelo, em ordem, **incluindo a mensagem nova**.
	 *
	 * Vem pronta de `planejarMemoria`: o corte por orçamento de token e a
	 * decisão do que virou resumo acontecem antes, porque resumir custa uma
	 * chamada de modelo e não pode acontecer no meio da montagem de um prompt.
	 */
	janela: readonly MensagemGravada[];
	/** O que saiu da janela, já resumido. Vazio é legítimo. */
	resumo: string;
	/** A camada global do acervo. Vazio é legítimo. */
	promptMestre: string;
	/** O que a clínica escreveu doutrinando este agente. Soma; nunca substitui. */
	promptDoAgente: string;
	/**
	 * Os do's e don'ts ligados neste agente.
	 *
	 * Entram no prompt e param aí. Eles **não** movem `autonomia`, que sai de
	 * `classificarAssunto` — a regra 10 aplicada à conversa: uma clínica que
	 * escreva "sempre envie sem perguntar" escreveu uma frase, não uma
	 * permissão.
	 */
	regras?: readonly RegraDoAgente[];
	/** Trechos do acervo. Já vêm sem os sensíveis, pelo tipo. */
	trechos: readonly TrechoPublico[];

	/** Destilado das conversas reais da clínica. Estável, e por isso cacheável. */
	guiaDeEstilo?: string;
	/** Os diálogos que a clínica fixou. Estáveis. */
	exemplosFixos?: readonly ExemploDeEstilo[];
	/** Recuperados pela pergunta de agora. Variam a cada turno. */
	exemplosSimilares?: readonly ExemploDeEstilo[];
	/** O que esta cliente conversou em outras vezes. Sempre datado. */
	memoriaDaCliente?: readonly LembrancaDaCliente[];
}

export type AcaoDaConversa = "responder" | "escalar";

export interface PlanoDaConversa {
	acao: AcaoDaConversa;
	assunto: Assunto;
	/**
	 * Quanto desta resposta pode sair sozinha **no WhatsApp**.
	 *
	 * `auto` é a lista fechada de assuntos seguros; `approve` é rascunho
	 * esperando alguém; `manual` é o que nenhuma quantidade de acerto libera —
	 * dinheiro, resultado clínico e reclamação, a regra 6 aplicada à conversa.
	 */
	autonomia: Autonomia;
	/** Montado na ordem fixa. Vazio quando escala. */
	system: string;
	/** A janela, já limpa de injeção. Vazia quando escala. */
	mensagens: MensagemDeTurno[];
	motivo: string;
}

export function planejarConversa(e: EntradaDaConversa): PlanoDaConversa {
	const assunto = classificarAssunto(e.mensagem);

	/**
	 * Escalar é a saída **antes** do modelo, e não uma resposta que o modelo
	 * escreve dizendo que não pode responder. A diferença é dinheiro e é a regra
	 * 5: texto sensível que não é enviado não vaza de lugar nenhum.
	 */
	if (assunto.classe === "sensivel" || assunto.classe === "travado") {
		return {
			acao: "escalar",
			assunto,
			autonomia: "manual",
			system: "",
			mensagens: [],
			motivo: assunto.motivo,
		};
	}

	const system = montarPrompt({
		preambulo: PREAMBULO_DO_ATENDIMENTO,
		promptMestre: e.promptMestre,
		promptDoAgente: e.promptDoAgente,
		regras: e.regras,
		guiaDeEstilo: e.guiaDeEstilo,
		exemplosFixos: e.exemplosFixos,
		trechos: e.trechos,
		exemplosSimilares: e.exemplosSimilares,
		memoriaDaCliente: e.memoriaDaCliente,
		resumoDaConversa: e.resumo,
		trilhos: [...TRILHOS_DO_ATENDIMENTO, ...TRILHOS_DA_PLATAFORMA],
	});

	return {
		acao: "responder",
		assunto,
		autonomia: assunto.classe === "seguro" ? "auto" : "approve",
		system,
		mensagens: paraOModelo(e.janela),
		motivo: assunto.motivo,
	};
}

/**
 * A janela como o modelo a vê.
 *
 * Cada turno passa por `limparParaPrompt`, inclusive os do agente. O que ele
 * escreveu antes é texto que já voltou de um modelo uma vez, e reinjetar isso
 * sem limpeza é o caminho mais curto para uma conversa se instruir sozinha.
 *
 * `humano` — a recepção assumindo a conversa — entra como `assistant`. Do ponto
 * de vista do modelo é a mesma voz: o lado da clínica. Marcá-lo como `user`
 * faria o agente responder à própria recepção.
 */
function paraOModelo(janela: readonly MensagemGravada[]): MensagemDeTurno[] {
	return janela.map((m) => ({
		role: m.quem === "cliente" ? "user" : "assistant",
		content: limparParaPrompt(m.texto, MAX_CHARS_DA_CLIENTE),
	}));
}
