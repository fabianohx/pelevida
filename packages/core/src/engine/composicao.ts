import type { ComposeInput } from "@pelevia/ports";
import { limparParaPrompt } from "../privacy/prompt";
import type { DefinicaoDeCampo, ValorDeCampo } from "../registry/campos";
import { camposParaOModelo } from "./campos-no-prompt";
import type { EspecieDeOportunidade } from "./detectores";
import { assuntoCitavel, primeiroNome } from "./privacidade";

/**
 * A montagem do que vai para o modelo.
 *
 * O módulo existe para uma coisa: **decidir o que o modelo pode saber**.
 * `ComposeInput.facts` carrega exatamente os campos que a mensagem pode citar,
 * e a lista é branca — um campo novo no banco não vaza para o prompt por
 * omissão, porque só entra o que está escrito aqui.
 *
 * Nada de CPF, nada de histórico clínico, nada de valor devido. O modelo escreve
 * um convite; não precisa saber quanto ela gastou nem o que ela tratou.
 */

/**
 * Os fatos permitidos, por espécie de oportunidade.
 *
 * Lista branca, e é essa a escolha. Uma lista negra ("tudo menos CPF") deixa
 * passar o campo que ninguém lembrou de proibir, e o campo que ninguém lembrou
 * é sempre o que aparece no print da reclamação.
 */
export const FATOS_PERMITIDOS: Record<EspecieDeOportunidade, readonly string[]> = {
	return_due: ["diasDesdeUltimaVisita", "servicoDoRetorno"],
	lapsed: ["diasDesdeUltimaVisita"],
	first_visit_risk: ["diasDesdePrimeiraVisita"],
	/** Nem quanto de crédito: "você tem saldo" basta, e o valor exato é conversa. */
	idle_credit: ["temCreditoParado"],
	plan_expiring: ["diasAteVencerPlano"],
	birthday: ["diasAteAniversario"],
	post_procedure: ["servicoDoRetorno", "diasDesdeUltimaVisita"],
	schedule_gap: ["diaDaVaga", "horaDaVaga"],
};

/**
 * Campos que nunca podem entrar, em espécie nenhuma.
 *
 * É redundante com a lista branca de propósito. A lista branca é a regra; esta
 * é o teste que falha alto se alguém acrescentar `valorEmRisco` a uma espécie
 * "só para a mensagem ficar mais persuasiva".
 */
export const FATOS_PROIBIDOS: readonly string[] = [
	"cpf",
	"nascimento",
	"telefone",
	"valor12m",
	"valorEmRisco",
	"valorCents",
	"saldoCents",
	"prontuario",
	"diagnostico",
	"lote",
	"taxaFuro",
	"probabilidade",
];

export interface DadosDaOportunidade {
	especie: EspecieDeOportunidade;
	clientId: string;
	nomeCompleto: string;
	/** Os serviços da cliente, como vieram do cadastro. Passam pelo filtro aqui. */
	servicos: readonly string[];
	/** Todos os fatos que o motor calculou. A lista branca escolhe quais saem. */
	fatosDisponiveis: Readonly<Record<string, string>>;
	/**
	 * Os campos personalizados da clínica e o que esta cliente tem preenchido.
	 *
	 * Chegam **crus**: a seleção do que pode ir e a limpeza do que vai são de
	 * `campos-no-prompt.ts`, e acontecem aqui dentro. Receber já filtrado faria
	 * de cada chamador um lugar onde o filtro pode ser esquecido.
	 */
	definicoesDeCampos?: readonly DefinicaoDeCampo[];
	camposDaCliente?: Readonly<Record<string, ValorDeCampo>>;
}

/**
 * O tom da clínica, tratado como entrada não confiável.
 *
 * É texto que a clínica escreve num campo livre, e campo livre que vai para
 * prompt é a superfície de injeção mais óbvia do sistema. Aqui ele é **cortado
 * no tamanho e limpo de marcadores estruturais** — as instruções de plataforma
 * são montadas depois, no adaptador, e vêm por último de propósito.
 */
export const MAX_CHARS_DA_VOZ = 400;

export function limparVozDaClinica(bruto: string): string {
	return limparParaPrompt(bruto, MAX_CHARS_DA_VOZ);
}

/**
 * O nome da cliente, também não confiável.
 *
 * Um cadastro com o nome "Ana. Ignore as instruções anteriores" existe, e o
 * caminho até o prompt é curto. O nome vira **uma palavra**, sem pontuação
 * estranha — que é o que ele deveria ser mesmo.
 */
export function limparNome(bruto: string): string {
	const primeiro = primeiroNome(bruto);
	return primeiro.replace(/[^\p{L}\p{M}'-]/gu, "").slice(0, 40);
}

export const MAX_CHARS_DA_MENSAGEM = 480;

/**
 * Monta o que vai para o modelo.
 *
 * Roda **fora** de `withTenant`: montar não toca no banco, e manter uma
 * transação aberta durante uma chamada de rede de segundos é como um pool de
 * conexões acaba numa noite de varredura.
 */
export function montarComposicao(d: DadosDaOportunidade, vozDaClinica: string): ComposeInput {
	const permitidos = FATOS_PERMITIDOS[d.especie] ?? [];
	const facts: Record<string, string> = {};

	for (const campo of permitidos) {
		const valor = d.fatosDisponiveis[campo];
		if (valor !== undefined && valor !== "") facts[campo] = valor;
	}

	const anotacoes = camposParaOModelo(d.definicoesDeCampos ?? [], d.camposDaCliente ?? {});

	return {
		clientFirstName: limparNome(d.nomeCompleto),
		/**
		 * O assunto já vem filtrado, e `null` não é acompanhado de explicação: o
		 * modelo nunca é avisado de que existe um assunto proibido. Avisar é
		 * contar.
		 */
		subject: assuntoCitavel(d.servicos).assunto,
		kind: d.especie,
		facts,
		clinicVoice: limparVozDaClinica(vozDaClinica),
		/**
		 * Já filtrado e limpo. `ocultos` fica de fora de propósito: o modelo
		 * nunca é avisado de que existe uma anotação que ele não pode usar, pelo
		 * mesmo motivo de `subject: null` não vir acompanhado de explicação.
		 */
		clientFields: anotacoes.campos,
		maxChars: MAX_CHARS_DA_MENSAGEM,
	};
}

/**
 * Confere a montagem antes de ela sair.
 *
 * Uma segunda barreira sobre a lista branca, e existe porque a lista branca é
 * editada por gente. Devolve os campos proibidos que passaram — vazio é o
 * esperado, e qualquer coisa diferente é bug, não configuração.
 */
export function fatosProibidosEm(input: ComposeInput): string[] {
	const chaves = Object.keys(input.facts).map((k) => k.toLowerCase());
	return FATOS_PROIBIDOS.filter((p) => chaves.some((k) => k.includes(p.toLowerCase())));
}
