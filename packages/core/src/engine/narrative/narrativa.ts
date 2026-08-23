import type { CausaCrua, EspecieDeCausa, FatosDoMes } from "./fatos";

/**
 * O mês explicado em português.
 *
 * A regra que organiza o módulo inteiro: **nomear a causa, não o delta.**
 * "A receita caiu 12%" é um termômetro; "oito clientes de plano não
 * renovaram" é uma coisa que alguém pode fazer alguma coisa a respeito na
 * segunda de manhã. O primeiro faz a dona olhar o gráfico; o segundo faz ela
 * pegar o telefone.
 *
 * Nada aqui chama modelo. As frases são montadas dos números recebidos, e
 * `numerosDaNarrativa` existe para provar isso: todo número que aparece no
 * texto tem que estar na lista de números calculados.
 */

export interface Frase {
	texto: string;
	/**
	 * Verdadeiro quando o número é estimado. A tela **precisa** rotular, e a
	 * frase já vem com a palavra dentro — as duas coisas, porque uma tela nova
	 * pode esquecer o rótulo e a frase vai junto de qualquer jeito.
	 */
	estimativa: boolean;
	/** Os centavos e contagens que a frase cita. É o que o guarda confere. */
	numeros: number[];
}

export interface Narrativa {
	titulo: string;
	frases: Frase[];
}

function reais(cents: number): string {
	return (Math.abs(cents) / 100).toLocaleString("pt-BR", {
		style: "currency",
		currency: "BRL",
	});
}

const MES = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

export function nomeDoMes(iso: string): string {
	const [ano, mes] = iso.split("-");
	return `${MES[Number(mes) - 1] ?? iso} de ${ano}`;
}

function plural(n: number, um: string, muitos: string): string {
	return `${n} ${n === 1 ? um : muitos}`;
}

/**
 * A frase de cada causa.
 *
 * Cada uma diz **quem** e **quanto**. Uma causa sem gente ("o ticket caiu") diz
 * o quanto e admite que não aponta ninguém — é honesto e é útil: ticket caindo
 * sem cliente sumindo é problema de mix, não de retenção.
 */
function fraseDaCausa(c: CausaCrua): string {
	const valor = reais(c.efeitoCents);

	const textos: Record<EspecieDeCausa, string> = {
		plano_nao_renovado: `${plural(c.quantidade, "cliente de plano não renovou", "clientes de plano não renovaram")}, ${valor} a menos`,
		cliente_sumiu: `${plural(c.quantidade, "cliente que vinha todo mês não veio", "clientes que vinham todo mês não vieram")}, ${valor} a menos`,
		cliente_novo: `${plural(c.quantidade, "cliente nova", "clientes novas")} trouxeram ${valor}`,
		ticket:
			c.efeitoCents < 0
				? `o valor médio por venda caiu, ${valor} a menos no total`
				: `o valor médio por venda subiu, ${valor} a mais no total`,
		volume:
			c.efeitoCents < 0
				? `${plural(c.quantidade, "atendimento a menos", "atendimentos a menos")}, ${valor}`
				: `${plural(c.quantidade, "atendimento a mais", "atendimentos a mais")}, ${valor}`,
	};

	return textos[c.especie];
}

/** Quanto as causas identificadas explicam da variação. */
export function explicado(causas: readonly CausaCrua[]): number {
	return causas.reduce((a, c) => a + c.efeitoCents, 0);
}

export function narrarMes(f: FatosDoMes): Narrativa {
	const delta = f.receitaCents - f.receitaAnteriorCents;
	const frases: Frase[] = [];

	frases.push({
		texto: `${nomeDoMes(f.mes)} fechou em ${reais(f.receitaCents)}, contra ${reais(
			f.receitaAnteriorCents,
		)} no mês anterior.`,
		estimativa: false,
		numeros: [f.receitaCents, f.receitaAnteriorCents],
	});

	/**
	 * As causas vêm ordenadas por tamanho do efeito, e só as que empurram para o
	 * mesmo lado da variação. Listar um ganho de mil reais dentro da explicação
	 * de uma queda de doze mil confunde mais do que informa.
	 */
	const relevantes = [...f.causas]
		.filter((c) => c.efeitoCents !== 0 && Math.sign(c.efeitoCents) === Math.sign(delta || 1))
		.sort((a, b) => Math.abs(b.efeitoCents) - Math.abs(a.efeitoCents));

	if (delta === 0) {
		frases.push({
			texto: "A receita ficou igual à do mês anterior.",
			estimativa: false,
			numeros: [],
		});
	} else if (relevantes.length === 0) {
		/**
		 * Sem causa identificada, a narrativa **diz isso** em vez de inventar
		 * uma. Uma explicação errada é pior que nenhuma: ela manda a clínica
		 * agir no lugar errado.
		 */
		frases.push({
			texto: `A diferença de ${reais(delta)} está espalhada — nenhuma causa isolada explica.`,
			estimativa: false,
			numeros: [delta],
		});
	} else {
		for (const c of relevantes.slice(0, 3)) {
			const t = fraseDaCausa(c);
			frases.push({
				texto: `${t.charAt(0).toUpperCase()}${t.slice(1)}.`,
				estimativa: false,
				numeros: [c.quantidade, c.efeitoCents].filter((n) => n !== 0),
			});
		}

		/**
		 * O resto não explicado aparece. Sem ele, três causas somando oito mil
		 * parecem explicar uma queda de doze — e a clínica resolve as três e não
		 * entende por que o mês seguinte não voltou.
		 */
		const resto = delta - explicado(relevantes);
		if (Math.abs(resto) >= 100) {
			/**
			 * O resto pode apontar para o **outro lado**: causas somando oito mil
			 * a mais num mês que só subiu dois mil querem dizer que algo caiu seis
			 * mil em silêncio. `reais` imprime o módulo de propósito — o sinal
			 * quem carrega é a palavra — então as duas situações precisam de duas
			 * frases. Com uma só, "explicam 5.430 da diferença; os outros 3.630
			 * estão espalhados" afirma uma soma que não fecha, e é a clínica que
			 * percebe primeiro.
			 */
			const mesmoSentido = delta === 0 || Math.sign(resto) === Math.sign(delta);
			frases.push({
				texto: mesmoSentido
					? `As causas acima explicam ${reais(explicado(relevantes))} da diferença; ` +
						`os outros ${reais(resto)} estão espalhados.`
					: `As causas acima somam ${reais(explicado(relevantes))}, mais que a diferença do mês; ` +
						`${reais(resto)} vieram de movimentos no sentido contrário, espalhados.`,
				estimativa: false,
				numeros: [explicado(relevantes), resto],
			});
		}
	}

	if (f.mensagensEnviadas > 0) {
		frases.push({
			texto: `O motor mandou ${plural(f.mensagensEnviadas, "mensagem", "mensagens")} e ${plural(
				f.mensagensRespondidas,
				"foi respondida",
				"foram respondidas",
			)}.`,
			estimativa: false,
			numeros: [f.mensagensEnviadas, f.mensagensRespondidas],
		});

		/**
		 * A atribuição é **estimativa**, e a frase diz a palavra. Não existe
		 * forma de saber se a cliente voltou por causa da mensagem ou porque já
		 * ia voltar, e um número de atribuição apresentado como certeza é a
		 * métrica mais fácil de usar para justificar a mensalidade — o que é
		 * exatamente o motivo de ele precisar do rótulo.
		 */
		frases.push({
			texto: `Estimativa: ${reais(f.receitaAtribuidaCents)} da receita vieram de clientes que voltaram depois de uma dessas mensagens. É uma estimativa — não dá para saber quem voltaria de qualquer jeito.`,
			estimativa: true,
			numeros: [f.receitaAtribuidaCents],
		});
	}

	return { titulo: nomeDoMes(f.mes), frases };
}

// ── o guarda ──────────────────────────────────────────────────────────

/**
 * Todo número que a narrativa cita, em centavos e contagens.
 *
 * Existe para o guarda abaixo, e o guarda existe porque a narrativa é o lugar
 * mais tentador do sistema para pedir ajuda a um modelo — e o lugar em que um
 * número inventado é mais difícil de notar, porque a frase soa bem.
 */
export function numerosDaNarrativa(n: Narrativa): number[] {
	return n.frases.flatMap((f) => f.numeros);
}

/**
 * Um número escrito, e nada além dele.
 *
 * Termina em dígito de propósito: `\d[\d.,]*` engole a vírgula que separa a
 * frase — "R$ 8.800,00, contra" vira "8.800,00," e nunca bate com nada. Foi o
 * primeiro defeito deste guarda, e é o tipo que reprova texto correto.
 */
const DIGITOS = /\d[\d.,]*\d|\d/g;

/**
 * Confere que o texto não contém número que não foi calculado.
 *
 * Compara o que está **escrito** com o que foi permitido. Se um dia um modelo
 * entrar aqui para melhorar o texto, ele passa por esta função — e um número a
 * mais na frase reprova, por mais bonita que ela esteja.
 *
 * Compara em centavos e também em reais escritos, porque a frase mostra
 * `R$ 1.234,00` e o número calculado é `123400`.
 */
export function semNumeroInventado(texto: string, permitidos: readonly number[]): boolean {
	const aceitos = new Set<string>();
	for (const n of permitidos) {
		const abs = Math.abs(n);
		aceitos.add(String(abs));
		aceitos.add(
			(abs / 100)
				.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
				.replace(/^R\$\s*/, ""),
		);
		aceitos.add((abs / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }));
	}

	for (const achado of texto.match(DIGITOS) ?? []) {
		if (!aceitos.has(achado)) return false;
	}
	return true;
}
