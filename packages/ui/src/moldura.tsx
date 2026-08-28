import type { ReactNode } from "react";

/**
 * A casca de uma tela do app: trilho à esquerda, barra de contexto no topo.
 *
 * Existe porque há **dois** cascos — o da clínica e o da Secretaria Virtual,
 * que tem trilho próprio — e o que eles têm em comum não é estilo, é a moldura:
 * a mesma grade, o mesmo `aside` grudado, a mesma barra de 80px, o mesmo
 * respiro do conteúdo. Isso estava copiado classe por classe nos dois, e mudar
 * a altura da barra num lugar e esquecer o outro é a deriva silenciosa que este
 * projeto já pagou com token fora do vocabulário: nada quebra, só desalinha.
 *
 * O que **não** entra aqui é o conteúdo do trilho e o da barra. Esses são
 * genuinamente diferentes — grupos com contador e identidade de um lado, seções
 * e sinais de prontidão do outro — e forçá-los num componente só trocaria a
 * duplicação por uma pilha de props opcionais.
 */
export function Moldura({
	trilho,
	topo,
	children,
}: {
	/** O conteúdo da barra lateral, do topo dela ao rodapé. */
	trilho: ReactNode;
	/** O conteúdo da barra de contexto. */
	topo: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="grid min-h-screen grid-cols-[var(--spacing-rail)_minmax(0,1fr)]">
			<aside className="sticky top-0 flex h-screen flex-col border-r border-hairline-soft bg-canvas">
				{trilho}
			</aside>

			<div className="flex min-w-0 flex-col bg-canvas">
				<header
					className="sticky top-0 z-20 flex h-[80px] flex-none items-center gap-lg
					           border-b border-hairline-soft bg-canvas px-xl"
				>
					{topo}
				</header>

				<main className="p-section pt-xl">{children}</main>
			</div>
		</div>
	);
}
