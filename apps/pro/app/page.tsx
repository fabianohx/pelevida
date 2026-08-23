import { redirect } from "next/navigation";

/** A raiz não tem tela: o app começa no dia. */
export default function Raiz() {
	redirect("/hoje");
}
