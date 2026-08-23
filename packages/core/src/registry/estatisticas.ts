import { mediana } from "../engine/comportamental";

/**
 * As quatro estatísticas da ficha, cada uma com a conta ao lado.
 *
 * A conta não é enfeite. Uma clínica que vê "probabilidade de retorno: 38%" e
 * não sabe de onde saiu faz uma de duas coisas: ignora o número, ou confia nele
 * demais. As duas são piores do que mostrar a divisão.
 *
 * Puro de propósito: o repositório traz os fatos crus (datas, centavos,
 * contagens) e este módulo faz a aritmética. É o que permite testar a régua sem
 * banco — e é onde as armadilhas moram.
 */

export interface FatosDaCliente {
	/** Datas de atendimento, em ordem, `YYYY-MM-DD`. */
	visitas: readonly string[];
	/** Quanto ela gastou, em centavos, já sem venda cancelada. */
	gastoCents: number;
	/** Quantas vendas contaram como receita. */
	vendas: number;
	agendamentos: number;
	faltas: number;
	/** A probabilidade da oportunidade aberta, se houver. */
	probabilidadeDeRetorno: number | null;
	/** Se essa probabilidade veio do histórico da clínica ou do prior. */
	baseadaEmDadoLocal: boolean;
}

export interface Estatistica {
	rotulo: string;
	/** O valor já formatado. Nulo quando não dá para calcular. */
	valor: string | null;
	/** A conta, em português. É o que impede o número de virar oráculo. */
	conta: string;
	/** Verdadeiro quando o número é estimativa, e a tela precisa rotular. */
	estimativa: boolean;
}

/** Quantas visitas são necessárias para o intervalo ter significado. */
export const MIN_VISITAS_PARA_INTERVALO = 3;

function reais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function diasEntre(de: string, ate: string): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / dia);
}

/**
 * Os intervalos entre visitas consecutivas.
 *
 * Duas visitas dão **um** intervalo, e um intervalo não é uma régua: é um
 * número. Por isso o mínimo é três visitas — daí em diante existe mediana, e
 * mediana resiste ao encaixe de emergência que um dia entrou no meio.
 */
export function intervalosEntreVisitas(visitas: readonly string[]): number[] {
	const fora: number[] = [];
	for (let i = 1; i < visitas.length; i++) {
		fora.push(diasEntre(visitas[i - 1] as string, visitas[i] as string));
	}
	return fora;
}

export function ticket(f: FatosDaCliente): Estatistica {
	if (f.vendas === 0) {
		return {
			rotulo: "Ticket médio",
			valor: null,
			conta: "Ela ainda não comprou nada.",
			estimativa: false,
		};
	}

	/**
	 * Dividido por **vendas**, não por visitas. Um pacote de dez sessões é uma
	 * venda e dez visitas; dividir por visitas daria um décimo do ticket real e
	 * a clínica decidiria preço em cima disso.
	 */
	const media = Math.round(f.gastoCents / f.vendas);
	return {
		rotulo: "Ticket médio",
		valor: reais(media),
		conta: `${reais(f.gastoCents)} em ${f.vendas} ${f.vendas === 1 ? "compra" : "compras"} ÷ ${f.vendas} = ${reais(media)}`,
		estimativa: false,
	};
}

export function intervaloEntreVisitas(f: FatosDaCliente): Estatistica {
	const intervalos = intervalosEntreVisitas(f.visitas);

	if (f.visitas.length < MIN_VISITAS_PARA_INTERVALO) {
		return {
			rotulo: "Intervalo entre visitas",
			valor: null,
			conta:
				f.visitas.length <= 1
					? "Uma visita não dá intervalo nenhum."
					: `Duas visitas dão um intervalo só (${intervalos[0]} dias), e um número não é um padrão.`,
			estimativa: false,
		};
	}

	const m = mediana(intervalos) as number;
	return {
		rotulo: "Intervalo entre visitas",
		valor: `${Math.round(m)} dias`,
		conta: `mediana de ${intervalos.length} intervalos entre ${f.visitas.length} visitas`,
		estimativa: false,
	};
}

export function taxaDeFalta(f: FatosDaCliente): Estatistica {
	if (f.agendamentos === 0) {
		return {
			rotulo: "Faltas",
			valor: null,
			conta: "Ela ainda não teve horário marcado.",
			estimativa: false,
		};
	}

	const taxa = f.faltas / f.agendamentos;
	return {
		rotulo: "Faltas",
		valor: `${Math.round(taxa * 100)}%`,
		conta: `${f.faltas} ${f.faltas === 1 ? "falta" : "faltas"} em ${f.agendamentos} ${
			f.agendamentos === 1 ? "horário marcado" : "horários marcados"
		}`,
		estimativa: false,
	};
}

export function probabilidadeDeRetorno(f: FatosDaCliente): Estatistica {
	if (f.probabilidadeDeRetorno === null) {
		return {
			rotulo: "Chance de voltar",
			valor: null,
			conta: "Não há oportunidade aberta para esta cliente.",
			estimativa: false,
		};
	}

	return {
		rotulo: "Chance de voltar",
		valor: `${Math.round(f.probabilidadeDeRetorno * 100)}%`,
		/**
		 * A origem faz parte da conta. Um número tirado do prior da indústria e
		 * um número tirado de trezentas mensagens desta clínica merecem confiança
		 * diferente, e a tela não pode apresentá-los igual.
		 */
		conta: f.baseadaEmDadoLocal
			? "a partir do que esta clínica já respondeu a mensagens deste tipo"
			: "a partir da média do setor — esta clínica ainda não tem histórico deste tipo",
		/** **Sempre** estimativa. Nunca vira promessa, nem quando o dado é local. */
		estimativa: true,
	};
}

export function estatisticasDaFicha(f: FatosDaCliente): Estatistica[] {
	return [ticket(f), intervaloEntreVisitas(f), probabilidadeDeRetorno(f), taxaDeFalta(f)];
}

// ── o gráfico de visitas ──────────────────────────────────────────────

export interface BarraDeVisitas {
	/** `YYYY-MM`. */
	mes: string;
	visitas: number;
}

/**
 * As visitas por mês, sem buracos.
 *
 * Os meses vazios entram com zero: um gráfico que pula de março para setembro
 * desenha uma linha suave sobre cinco meses de ausência, e a ausência é
 * exatamente o que a tela precisa mostrar.
 */
export function visitasPorMes(visitas: readonly string[]): BarraDeVisitas[] {
	if (visitas.length === 0) return [];

	const contagem = new Map<string, number>();
	for (const v of visitas) {
		const mes = v.slice(0, 7);
		contagem.set(mes, (contagem.get(mes) ?? 0) + 1);
	}

	const meses = [...contagem.keys()].sort();
	const primeiro = meses[0] as string;
	const ultimo = meses.at(-1) as string;

	const fora: BarraDeVisitas[] = [];
	let [ano, mes] = primeiro.split("-").map(Number) as [number, number];
	const [anoFim, mesFim] = ultimo.split("-").map(Number) as [number, number];

	while (ano < anoFim || (ano === anoFim && mes <= mesFim)) {
		const chave = `${ano}-${String(mes).padStart(2, "0")}`;
		fora.push({ mes: chave, visitas: contagem.get(chave) ?? 0 });
		mes += 1;
		if (mes > 12) {
			mes = 1;
			ano += 1;
		}
	}

	return fora;
}

/**
 * O estado vazio que ensina.
 *
 * Uma barra só não é um gráfico — é um retângulo. Em vez de esconder, a tela
 * diz **por que** aquilo é o problema: a cliente de uma visita é a que a
 * clínica perde sem perceber, porque não há padrão nenhum para notar quebrado.
 *
 * Devolve `null` quando há histórico suficiente e o gráfico se explica sozinho.
 */
export function porQueUmaBarraSo(visitas: readonly string[]): string | null {
	if (visitas.length === 0) {
		return (
			"Ela nunca veio. Não há nada para comparar — e é por isso que o primeiro retorno é " +
			"o mais difícil de conseguir e o mais caro de perder."
		);
	}
	if (visitas.length === 1) {
		return (
			"Uma visita é uma barra, não um gráfico. Sem a segunda não existe intervalo, e sem " +
			"intervalo o motor não tem como notar que ela parou de vir: não há padrão para quebrar. " +
			"É a cliente que some sem ninguém perceber."
		);
	}
	if (visitas.length === 2) {
		return (
			"Duas visitas dão um intervalo só. Ele aparece no gráfico, mas ainda é um número — " +
			"não uma régua. A partir da terceira o motor passa a ter mediana."
		);
	}
	return null;
}
