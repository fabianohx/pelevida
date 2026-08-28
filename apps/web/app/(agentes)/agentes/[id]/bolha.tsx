"use client";

import { lerFormatacao, type Marca } from "@pelevia/core/browser";

/**
 * Uma mensagem, como ela apareceria no WhatsApp.
 *
 * A tela de ensaio existe para a dona **julgar** o atendimento, e ninguém julga
 * um atendimento lendo `*sábado*` com os asteriscos à mostra. O que ela precisa
 * ver é o que a cliente veria — inclusive quando o modelo erra o formato e
 * escreve Markdown de verdade: aí os dois asteriscos aparecem aqui também, que
 * é exatamente o defeito que se quer flagrar antes de ligar o número.
 *
 * O texto vem de um modelo e é tratado como não confiável: `lerFormatacao`
 * devolve segmentos e cada um vira um elemento com o texto dentro, escapado
 * pelo React. Não há caminho por onde marcação vinda de uma mensagem de cliente
 * alcance o documento.
 */

const CLASSE: Record<Marca, string> = {
	negrito: "font-medium text-ink",
	italico: "italic",
	riscado: "line-through",
	mono: "font-mono",
};

export function Formatado({ texto }: { texto: string }) {
	const linhas = lerFormatacao(texto);

	return (
		<>
			{linhas.map((linha, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: linhas de um texto imutável
				<span key={i} className="block min-h-[1em]">
					{linha.segmentos.map((s, j) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: idem
						<span key={j} className={s.marcas.map((m) => CLASSE[m]).join(" ")}>
							{s.texto}
						</span>
					))}
				</span>
			))}
		</>
	);
}
