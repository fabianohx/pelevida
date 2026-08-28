import type { DiaCivil } from "./comportamental";
import { avaliar, type PerfilComportamental } from "./comportamental";
import type { EntradaDaVarredura, Oportunidade } from "./detectores";
import { varrer } from "./detectores";
import {
	type Autonomia,
	avaliarAntesDeCompor,
	avaliarMensagem,
	type ContextoDaMensagem,
} from "./guarda-corpo";
import { type EstatisticaLocal, ordenarPorValorEsperado, pontuar } from "./probabilidade";
import { aplicarRevisao, type ItemDaFila, type ReviewVerdict, VEREDICTO_VAZIO } from "./revisor";
import {
	autonomiaDe,
	type ConfiguracaoDeAutonomia,
	type ItemAvaliado,
	type Roteamento,
	rotear,
} from "./roteamento";

/**
 * A varredura noturna, do começo ao fim.
 *
 * varrer → pontuar → revisar → compor → guarda-corpo → rotear.
 *
 * A ordem não é arbitrária. **O guarda-corpo vem depois da composição** porque
 * ele julga o texto, não a intenção — e vem **antes** do roteamento porque uma
 * mensagem bloqueada não pode ocupar um dos cinco lugares. Cada etapa é uma
 * função pura; o que fala com banco e com modelo é quem chama.
 */

export interface ContagemDaVarredura {
	detectadas: number;
	pontuadas: number;
	suprimidasPeloRevisor: number;
	compostas: number;
	bloqueadas: number;
	adiadas: number;
	automaticas: number;
	noRadar: number;
	retidas: number;
}

export interface EntradaCompleta extends EntradaDaVarredura {
	/** Os perfis comportamentais, para o sinal de risco entrar na fila. */
	perfis: readonly PerfilComportamental[];
	/** O que a clínica aprendeu, por espécie. Vazio numa clínica nova. */
	estatisticas: ReadonlyMap<string, EstatisticaLocal>;
	config: ConfiguracaoDeAutonomia;
	fusoDaClinica: string;
}

/**
 * O texto de cada oportunidade, montado por quem chama.
 *
 * A varredura não chama o modelo: ela recebe os textos prontos. A separação é o
 * que permite testar o pipeline inteiro sem rede — e é o que faz a composição
 * acontecer fora de `withTenant`, como manda a Task 33.
 *
 * Recebe o item **já pontuado**, e não a oportunidade crua: quem compõe pode
 * querer saber que a chance é baixa para escolher um tom mais leve.
 */
export type Compositor = (o: ItemDaFila) => Promise<string>;

export interface ResultadoDaVarredura {
	roteamento: Roteamento;
	contagem: ContagemDaVarredura;
	suprimidas: ReturnType<typeof aplicarRevisao>["supressoes"];
	descartesDoRevisor: ReturnType<typeof aplicarRevisao>["descartes"];
}

export interface DadosDaCliente {
	optedOut: boolean;
	consentiuContato: boolean;
	horasDesdeAUltima: number | null;
}

export interface OpcoesDaVarredura {
	hoje: DiaCivil;
	agora: Date;
	compor: Compositor;
	/** O que o guarda-corpo precisa saber sobre cada cliente. */
	dadosDaCliente: (clientId: string) => DadosDaCliente;
	/**
	 * O revisor, chamado com a fila já pontuada.
	 *
	 * É função e não veredicto pronto porque **os ids da fila nascem aqui
	 * dentro**, e o veredicto fala por id. Quem chama não teria como escrever
	 * `suppress: ["2026-08-24-lapsed-cli_9-3"]` antes de a fila existir — a
	 * versão anterior deste campo era, na prática, impossível de preencher fora
	 * de um teste.
	 *
	 * Ausente, ou caindo, a varredura roteia a fila como ela estava: o revisor é
	 * um passo, não uma dependência.
	 */
	revisar?: (fila: readonly ItemDaFila[]) => Promise<ReviewVerdict>;
}

/**
 * Roda a noite inteira.
 *
 * O sinal comportamental entra como `lapsed` de valor conhecido: o modelo de
 * risco já sabe quanto a cliente vale e por que ela está saindo, e repetir essa
 * conta num detector seria ter duas versões dela.
 */
export async function rodarVarredura(
	entrada: EntradaCompleta,
	opts: OpcoesDaVarredura,
): Promise<ResultadoDaVarredura> {
	const emRisco: Oportunidade[] = entrada.perfis
		.map(avaliar)
		.filter((a) => a.emRisco)
		.map((a) => ({
			especie: "lapsed" as const,
			clientId: a.clientId,
			valorCents: a.perfil.valorEmRiscoCents ?? a.perfil.valor12mCents,
			explicacao: a.explicacao,
			validaAte: null,
		}));

	const detectadas = varrer(
		{ ...entrada, retornosDevidos: [...entrada.retornosDevidos, ...emRisco] },
		opts.hoje,
	);

	const pontuadas: ItemDaFila[] = ordenarPorValorEsperado(
		detectadas.map((o) => pontuar(o, entrada.estatisticas.get(o.especie))),
	).map((p, i) => ({ ...p, id: `${opts.hoje}-${p.especie}-${p.clientId || "clinica"}-${i}` }));

	const contextoDe = (item: ItemDaFila): Omit<ContextoDaMensagem, "corpo"> => {
		const dados = opts.dadosDaCliente(item.clientId);
		return {
			especie: item.especie,
			autonomia: autonomiaDe(item.especie, entrada.config) as Autonomia,
			quando: opts.agora,
			fusoDaClinica: entrada.fusoDaClinica,
			optedOut: dados.optedOut,
			consentiuContato: dados.consentiuContato,
			horasDesdeAUltima: dados.horasDesdeAUltima,
			temImagemAnexada: false,
		};
	};

	/**
	 * O pré-filtro, **antes do revisor e antes da composição**.
	 *
	 * As duas etapas caras da noite são as duas que chamam o modelo, e cinco das
	 * catorze regras do guarda-corpo já sabem a resposta sem ver o texto: quem
	 * pediu para sair, quem nunca consentiu, que horas são, quem acabou de
	 * receber. Numa base recém-importada isso é quase toda a fila.
	 *
	 * Perguntar antes **não afrouxa nada** — o pré-filtro só sabe dizer "não", e
	 * quem passa por ele enfrenta as catorze regras depois de composto. O que muda
	 * é que o revisor lê uma fila de quatro linhas em vez de trezentas, e o
	 * compositor escreve quatro mensagens em vez de trezentas para descartar
	 * duzentas e noventa e seis.
	 */
	const avaliadas: ItemAvaliado[] = [];
	const vivas: ItemDaFila[] = [];

	for (const item of pontuadas) {
		const antes = avaliarAntesDeCompor(contextoDe(item));
		if (antes === null) vivas.push(item);
		else avaliadas.push({ item, veredicto: antes });
	}

	const revisada = aplicarRevisao(vivas, await veredicto(vivas, opts.revisar));

	for (const item of revisada.fila) {
		const semCorpo = contextoDe(item);
		const corpo = await opts.compor(item);
		avaliadas.push({ item, veredicto: avaliarMensagem({ ...semCorpo, corpo }) });
	}

	const roteamento = rotear(avaliadas, entrada.config);

	return {
		roteamento,
		suprimidas: revisada.supressoes,
		descartesDoRevisor: revisada.descartes,
		contagem: {
			detectadas: detectadas.length,
			pontuadas: pontuadas.length,
			suprimidasPeloRevisor: revisada.supressoes.length,
			/** Só o que virou chamada de modelo. O resto foi barrado antes de existir. */
			compostas: revisada.fila.length,
			bloqueadas: roteamento.bloqueadas.length,
			adiadas: roteamento.adiadas.length,
			automaticas: roteamento.autopilot.length,
			noRadar: roteamento.radar.length,
			retidas: roteamento.retidas.length,
		},
	};
}

/**
 * O veredicto, com o revisor podendo faltar ou cair.
 *
 * O `catch` está aqui e não no chamador de propósito: um fornecedor de modelo
 * fora do ar não pode derrubar a noite, e deixar isso para quem chama é deixar
 * para quem esquece.
 */
async function veredicto(
	fila: readonly ItemDaFila[],
	revisar: OpcoesDaVarredura["revisar"],
): Promise<ReviewVerdict> {
	if (revisar === undefined) return VEREDICTO_VAZIO;
	try {
		return await revisar(fila);
	} catch {
		return VEREDICTO_VAZIO;
	}
}

/**
 * A conta fecha?
 *
 * Tudo que foi detectado tem que ter terminado em algum lugar: suprimido,
 * bloqueado, adiado, automático, no Radar ou retido. Uma oportunidade que some
 * no meio do caminho é o pior defeito possível deste módulo, porque ninguém
 * reclama de um card que nunca existiu.
 */
export function contagemFecha(c: ContagemDaVarredura): boolean {
	const saidas =
		c.suprimidasPeloRevisor + c.bloqueadas + c.adiadas + c.automaticas + c.noRadar + c.retidas;
	return saidas === c.detectadas;
}

export function fraseDaVarredura(c: ContagemDaVarredura): string {
	if (c.detectadas === 0) return "Nenhuma oportunidade esta noite.";

	const partes = [`${c.detectadas} ${c.detectadas === 1 ? "oportunidade" : "oportunidades"}`];
	if (c.automaticas > 0) partes.push(`${c.automaticas} no piloto automático`);
	if (c.noRadar > 0) partes.push(`${c.noRadar} no Radar`);
	if (c.retidas > 0) partes.push(`${c.retidas} retidas pelo teto`);
	if (c.bloqueadas > 0) partes.push(`${c.bloqueadas} bloqueadas`);
	if (c.adiadas > 0) partes.push(`${c.adiadas} adiadas para amanhã`);
	if (c.suprimidasPeloRevisor > 0) {
		partes.push(`${c.suprimidasPeloRevisor} suprimidas na revisão`);
	}
	return `${partes.join(" · ")}.`;
}
