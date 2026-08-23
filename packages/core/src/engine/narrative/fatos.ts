/**
 * Os fatos do mês, já calculados.
 *
 * O módulo de narrativa **não consulta nada**. Ele recebe números prontos e
 * escolhe as palavras — e é essa fronteira que garante o critério "o modelo
 * nunca inventa um número": não existe caminho por onde um número entre que
 * não seja este tipo.
 */

export interface FatosDoMes {
	/** `YYYY-MM`. */
	mes: string;
	receitaCents: number;
	receitaAnteriorCents: number;
	vendas: number;
	vendasAnteriores: number;
	atendimentos: number;
	atendimentosAnteriores: number;

	/** As causas identificadas, cada uma com o dinheiro que ela move. */
	causas: CausaCrua[];

	/** O que o motor mandou e o que voltou. Alimenta a parte de estimativa. */
	mensagensEnviadas: number;
	mensagensRespondidas: number;
	/** Receita atribuída a mensagem do motor. É **estimativa**, sempre. */
	receitaAtribuidaCents: number;
}

export type EspecieDeCausa =
	| "plano_nao_renovado"
	| "cliente_sumiu"
	| "cliente_novo"
	| "ticket"
	| "volume";

export interface CausaCrua {
	especie: EspecieDeCausa;
	/** Quantas pessoas, ou quantos atendimentos. Zero quando não conta gente. */
	quantidade: number;
	/** O efeito em centavos. Negativo é perda. */
	efeitoCents: number;
}
