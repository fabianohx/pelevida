import { emReais } from "../commerce/venda";
import type { DiaCivil } from "./comportamental";
import type { AtendimentoRecente, ClienteParaVarredura } from "./detectores";
import { diasAteOAniversario, diasEntre } from "./detectores";

/**
 * Os fatos que o motor sabe sobre uma cliente, num mapa.
 *
 * A lista branca de `FATOS_PERMITIDOS` escolhe **quais** desses saem por
 * espécie de oportunidade. Este arquivo produz o balde inteiro; ele não decide
 * nada sobre privacidade e não deve — juntar as duas responsabilidades faria a
 * lista branca depender de quem a alimenta.
 *
 * Todo valor é **string**, e é assim de propósito: eles vão para um prompt.
 * Número que chega ao modelo como número volta formatado de um jeito diferente
 * a cada vez.
 *
 * O que **não** está aqui: `diaDaVaga` e `horaDaVaga`, os dois fatos de
 * `schedule_gap`. Aquela espécie não tem cliente — `clientId` é vazio — e o
 * horário só existe dentro da explicação, que é texto. O card do Radar mostra
 * a explicação inteira; a mensagem, que precisaria dos dois campos, nunca sai
 * porque o guarda-corpo bloqueia mensagem sem destinatário.
 */

export interface DadosParaFatos {
	cliente: ClienteParaVarredura;
	/** O serviço do atendimento mais recente. Nulo quando ela nunca veio. */
	ultimoServico: string | null;
	hoje: DiaCivil;
}

export function fatosDaCliente(d: DadosParaFatos): Record<string, string> {
	const { cliente: c, hoje } = d;
	const fatos: Record<string, string> = {};

	if (c.ultimaVisita !== null) {
		fatos.diasDesdeUltimaVisita = String(diasEntre(c.ultimaVisita, hoje));
	}
	if (c.primeiraVisita !== null) {
		fatos.diasDesdePrimeiraVisita = String(diasEntre(c.primeiraVisita, hoje));
	}
	if (d.ultimoServico !== null && d.ultimoServico !== "") {
		fatos.servicoDoRetorno = d.ultimoServico;
	}
	/**
	 * "Sim", e nunca o valor. A lista branca de `idle_credit` já diz por quê:
	 * "você tem saldo" basta, e quanto é conversa de balcão.
	 */
	if (c.creditoCents > 0) {
		fatos.temCreditoParado = "sim";
	}
	if (c.planoVenceEm !== null) {
		fatos.diasAteVencerPlano = String(diasEntre(hoje, c.planoVenceEm));
	}
	if (c.aniversario !== null) {
		fatos.diasAteAniversario = String(diasAteOAniversario(c.aniversario, hoje));
	}

	return fatos;
}

/**
 * O serviço mais recente de cada cliente.
 *
 * Uma passada sobre a lista de atendimentos recentes, e não uma busca por
 * cliente: a varredura pergunta isso uma vez por oportunidade, e a busca linear
 * dentro do laço é como uma clínica grande fica lenta sem ninguém achar onde.
 */
export function ultimoServicoPorCliente(
	recentes: readonly AtendimentoRecente[],
): Map<string, string> {
	const mapa = new Map<string, { dia: DiaCivil; servico: string }>();

	for (const a of recentes) {
		const atual = mapa.get(a.clientId);
		if (atual === undefined || a.dia > atual.dia) {
			mapa.set(a.clientId, { dia: a.dia, servico: a.servico });
		}
	}

	return new Map([...mapa].map(([id, v]) => [id, v.servico]));
}

/**
 * Os mesmos fatos, com nome de tela.
 *
 * A evidência do card sai **do mesmo balde** que vai ao modelo, e isso é
 * propriedade e não coincidência: o que a clínica lê no card é o que o modelo
 * leu para escrever a mensagem. Duas fontes divergiriam, e a divergência
 * apareceria como uma mensagem citando um número que o card não mostra.
 *
 * A lista branca de `FATOS_PERMITIDOS` **não se aplica aqui**. Ela existe para
 * o que sai da clínica; isto fica dentro dela, e a dona pode ver o gasto anual
 * da própria cliente.
 */
const ROTULO_DO_FATO: Record<string, (v: string) => [string, string] | null> = {
	diasDesdeUltimaVisita: (v) => ["última visita", `há ${v} dias`],
	diasDesdePrimeiraVisita: (v) => ["primeira visita", `há ${v} dias`],
	servicoDoRetorno: (v) => ["serviço", v],
	temCreditoParado: () => ["crédito parado", "sim"],
	diasAteVencerPlano: (v) => ["plano vence", Number(v) < 0 ? "vencido" : `em ${v} dias`],
	diasAteAniversario: (v) => ["aniversário", Number(v) === 0 ? "hoje" : `em ${v} dias`],
};

/**
 * O que o card mostra como "por que agora".
 *
 * Pares, nunca um parágrafo. `última visita: há 146 dias` deixa a dona conferir
 * a conta; a mesma informação dentro de uma frase deixa ela confiar nela — e
 * confiar é o que ela para de fazer no dia em que um número estiver errado.
 *
 * A explicação em prosa continua existindo no motor e entra aqui **só quando
 * não há fato nenhum** para mostrar: é o caso do buraco na agenda, que é da
 * clínica e não de uma cliente.
 */
export function evidenciaDoCard(d: DadosParaFatos, explicacao: string): Record<string, string> {
	const fora: Record<string, string> = {};

	for (const [chave, valor] of Object.entries(fatosDaCliente(d))) {
		const par = ROTULO_DO_FATO[chave]?.(valor);
		if (par !== null && par !== undefined) fora[par[0]] = par[1];
	}

	/**
	 * O gasto do último ano entra **aqui e não nos fatos**.
	 *
	 * Ele está em `FATOS_PROIBIDOS`: nenhuma mensagem cita quanto a cliente
	 * gastou, em espécie nenhuma. Mas a dona pode ver o gasto da própria
	 * cliente, e é o número que separa "manda hoje" de "manda quando sobrar
	 * tempo". A proibição é sobre o que **sai** da clínica; isto fica dentro.
	 *
	 * Esta função alimenta só a coluna `evidence` da oportunidade, que só a tela
	 * lê. O caminho até o modelo é outro — `montarComposicao`, com a lista
	 * branca por espécie — e não passa por aqui.
	 */
	if (d.cliente.valor12mCents > 0) {
		fora["gasto no ano"] = emReais(d.cliente.valor12mCents);
	}

	if (Object.keys(fora).length === 0) fora.conta = explicacao;
	return fora;
}
