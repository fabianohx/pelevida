import type { EspecieDeOportunidade } from "../engine/detectores";
import type { ValorDeCampo } from "./campos";

/**
 * A cliente resumida numa linha.
 *
 * Vive no domínio, e não no repositório nem na tela, porque as duas pontas
 * precisam do mesmo tipo: o `packages/tenancy` monta a linha e o componente de
 * grade a desenha — e o componente é `"use client"`, que não pode importar
 * nada de servidor. Duas definições estruturalmente iguais divergiriam na
 * primeira coluna nova.
 */

export type SituacaoDeContato = "autorizado" | "sem_consentimento" | "saiu";

export interface ResumoDaCliente {
	id: string;
	nome: string;
	telefone: string | null;
	cpf: string | null;
	contato: SituacaoDeContato;
	visitas: number;
	/** `YYYY-MM-DD`, ou nulo para quem nunca veio. */
	ultimaVisita: string | null;
	gastoCents: number;
	ticketCents: number;
	/**
	 * A oportunidade aberta de maior valor. É a **mesma** conta que monta o
	 * Radar, sem o teto de cinco cards.
	 */
	sinal: EspecieDeOportunidade | null;
	sinalValorCents: number;
	sinalProbabilidade: number | null;
	/**
	 * Os campos personalizados da clínica, por chave.
	 *
	 * Já filtrados pela permissão de quem pediu a grade: campo marcado como
	 * clínico não chega nem ao navegador de quem não pode lê-lo. Esconder na
	 * tela deixaria o valor no HTML, que é onde ele seria encontrado.
	 */
	campos: Record<string, ValorDeCampo>;
}
