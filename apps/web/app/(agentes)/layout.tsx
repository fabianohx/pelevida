import { Moldura } from "@pelevia/ui";
import type { ReactNode } from "react";
import { Titulo, Trilho } from "./casco";
import { estadoDaOficina } from "./estado";

export const dynamic = "force-dynamic";

/**
 * A oficina de agentes: um módulo com casco próprio.
 *
 * **Este grupo de rotas não é servido de graça.** Não existe middleware neste
 * projeto: a autenticação do `apps/web` mora no layout de cada grupo, e um
 * grupo novo sem `exigirClinica` publica o módulo inteiro na internet sem
 * sintoma nenhum — a página simplesmente funciona. `pnpm lint:rota-publica`
 * tem `(agentes)` na lista fixa **e confere que este arquivo continua chamando
 * o portão** — ele vem de `estadoDaOficina`, que embrulha `comClinica`.
 *
 * O trilho da clínica sai de cena aqui de propósito. Quem está montando um
 * agente não vai ao Caixa no clique seguinte: a frota ocupa o lugar do menu
 * geral, e a saída é um link só, no topo.
 */
export default async function OficinaLayout({ children }: { children: ReactNode }) {
	const { podem, clinica, frota, conectado } = await estadoDaOficina();

	/**
	 * A frota vai para o cliente já reduzida ao que o trilho escreve. O prompt de
	 * cada agente, o motor e o guia de estilo não têm nada que fazer num menu, e
	 * o que atravessa a fronteira o navegador guarda.
	 */
	const noTrilho = frota.map((a) => ({
		id: a.id,
		nome: a.nome,
		atendeCanal: a.atendeCanal,
		exemplos: a.exemplos,
		acervoProprio: a.acervoProprio,
		regras: a.regras,
	}));

	return (
		<Moldura
			topo={<Titulo frota={noTrilho} />}
			trilho={
				<>
					{/*
					  A saída fica no topo, e diz para onde leva. Um módulo sem porta de
					  volta visível é um módulo em que a pessoa aperta o botão de voltar do
					  navegador — e perde o que estava editando.
					*/}
					<a
						href="/radar"
						className="mx-md mt-md flex items-center gap-sm rounded-md p-md text-caption-sm
					           text-muted no-underline transition-colors hover:bg-surface-soft hover:text-ink"
					>
						<span aria-hidden>←</span>
						<span className="min-w-0 truncate">{clinica}</span>
					</a>

					<Trilho frota={noTrilho} podem={[...podem]} conectado={conectado} />
				</>
			}
		>
			{children}
		</Moldura>
	);
}
