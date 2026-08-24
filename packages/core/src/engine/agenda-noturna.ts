import { horaLocal } from "./guarda-corpo";

/**
 * Quem varrer, quando, e em que ordem.
 *
 * A varredura roda às 3h **da clínica**, não às 3h do servidor: uma clínica em
 * Rio Branco e outra em Fortaleza têm três horas de diferença, e mandar
 * mensagem às 6h da manhã de uma delas é o tipo de erro que a cliente lembra.
 *
 * Puro, e é o ponto: o agendador não decide nada sozinho. Ele recebe a lista de
 * clínicas e a hora, e devolve quem está na vez. Testar "a clínica de Manaus
 * roda uma hora depois" não precisa de relógio nem de banco.
 */

export const HORA_DA_VARREDURA = 3;

export interface ClinicaNaFila {
	tenantId: string;
	/** IANA. `America/Manaus`, `America/Sao_Paulo`… */
	fuso: string;
	/** Em que shard ela mora. É por ele que o escalonamento se organiza. */
	datasourceId: string;
	/** Quando ela rodou pela última vez. Nulo = nunca rodou. */
	ultimaVarredura: Date | null;
}

/**
 * As clínicas cuja hora chegou.
 *
 * "Chegou" é: são 3h locais **e** ela não rodou hoje. A segunda metade é o que
 * torna o agendador seguro para rodar de dez em dez minutos — e é o que o faz
 * recuperar de uma queda sozinho, em vez de pular a noite inteira porque o
 * processo estava fora exatamente às 3h.
 */
export function clinicasNaVez(clinicas: readonly ClinicaNaFila[], agora: Date): ClinicaNaFila[] {
	return clinicas.filter((c) => {
		if (horaLocal(agora, c.fuso) !== HORA_DA_VARREDURA) return false;
		if (c.ultimaVarredura === null) return true;
		return diaLocal(c.ultimaVarredura, c.fuso) !== diaLocal(agora, c.fuso);
	});
}

export function diaLocal(quando: Date, fuso: string): string {
	return new Intl.DateTimeFormat("sv-SE", { timeZone: fuso }).format(quando);
}

/**
 * Um shard e as clínicas dele. `LoteDaNoite` e não `Lote`: `Lote` já é lote de
 * estoque, e dois tipos com o mesmo nome no mesmo pacote é o começo de um
 * import errado que compila.
 */
export interface LoteDaNoite {
	datasourceId: string;
	clinicas: ClinicaNaFila[];
}

/**
 * As clínicas repartidas por shard, uma de cada vez em cada um.
 *
 * Escalonar por shard e não globalmente: o gargalo é o banco, e trinta clínicas
 * do mesmo shard rodando juntas derrubam esse shard enquanto os outros ficam
 * ociosos. Rodadas paralelas **entre** shards e sequenciais **dentro** de cada
 * um é o formato que usa a frota inteira sem afundar nenhuma parte dela.
 */
export function porShard(clinicas: readonly ClinicaNaFila[]): LoteDaNoite[] {
	const mapa = new Map<string, ClinicaNaFila[]>();
	for (const c of clinicas) {
		const atual = mapa.get(c.datasourceId) ?? [];
		atual.push(c);
		mapa.set(c.datasourceId, atual);
	}

	return [...mapa.entries()]
		.map(([datasourceId, lista]) => ({
			datasourceId,
			/** Ordem estável: a mesma noite duas vezes roda na mesma ordem. */
			clinicas: [...lista].sort((a, b) => a.tenantId.localeCompare(b.tenantId)),
		}))
		.sort((a, b) => a.datasourceId.localeCompare(b.datasourceId));
}

export type ResultadoDaClinica =
	| { tenantId: string; ok: true }
	| { tenantId: string; ok: false; erro: string };

export interface ResumoDaNoiteInteira {
	rodaram: number;
	falharam: number;
	shardsFora: string[];
	resultados: ResultadoDaClinica[];
}

/**
 * Roda a noite, com o isolamento que a torna confiável.
 *
 * Duas camadas, e as duas importam:
 *
 * - **Uma clínica que estoura não derruba as outras do shard.** Um documento
 *   estranho no acervo de uma clínica não pode custar a noite de trinta.
 * - **Um shard fora não derruba a frota.** Ele é registrado e a noite continua
 *   nos outros; sem isso, o primeiro banco indisponível faz o Radar amanhecer
 *   vazio em todo mundo — e um Radar vazio parece "não havia nada", não
 *   "não rodou".
 */
export async function rodarNoite(
	lotes: readonly LoteDaNoite[],
	rodar: (c: ClinicaNaFila) => Promise<void>,
	aoFalharShard?: (datasourceId: string, erro: unknown) => void,
): Promise<ResumoDaNoiteInteira> {
	const shardsFora: string[] = [];

	const porLote = await Promise.all(
		lotes.map(async (lote) => {
			const resultados: ResultadoDaClinica[] = [];
			try {
				for (const c of lote.clinicas) {
					try {
						await rodar(c);
						resultados.push({ tenantId: c.tenantId, ok: true });
					} catch (e) {
						resultados.push({
							tenantId: c.tenantId,
							ok: false,
							erro: e instanceof Error ? e.message : String(e),
						});
					}
				}
			} catch (e) {
				/**
				 * Chegar aqui é o shard, não a clínica: o laço de dentro já engoliu o
				 * erro de cada uma. Uma conexão que morre no meio cai neste `catch`.
				 */
				shardsFora.push(lote.datasourceId);
				aoFalharShard?.(lote.datasourceId, e);
			}
			return resultados;
		}),
	);

	const resultados = porLote.flat();

	return {
		rodaram: resultados.filter((r) => r.ok).length,
		falharam: resultados.filter((r) => !r.ok).length,
		shardsFora,
		resultados,
	};
}

/** A frase do log da noite. É o que alguém lê às 8h para saber se rodou. */
export function fraseDaNoiteInteira(r: ResumoDaNoiteInteira): string {
	const partes = [`${r.rodaram} ${r.rodaram === 1 ? "clínica varrida" : "clínicas varridas"}`];
	if (r.falharam > 0) partes.push(`${r.falharam} com erro`);
	if (r.shardsFora.length > 0) partes.push(`shards fora: ${r.shardsFora.join(", ")}`);
	return `${partes.join(" · ")}.`;
}
