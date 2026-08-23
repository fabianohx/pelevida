import { redirect } from "next/navigation";

/**
 * A raiz do app é o Radar.
 *
 * Redireciona em vez de duplicar a tela: dois lugares renderizando os mesmos
 * cards divergem, e o que divergiu por último foi um rascunho que ficou no ar
 * dizendo "os cartões chegam na Task 36" depois de os cartões terem chegado.
 */
export default function Raiz() {
	redirect("/radar");
}
