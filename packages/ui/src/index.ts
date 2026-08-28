/**
 * Kit compartilhado entre `apps/web` e `apps/pro`.
 *
 * Token primeiro, componente depois: nada aqui antes de `theme.css` sair de
 * `.fabs-orch/design/core.css` na Task 4.
 */

export { Barras, type BarrasProps } from "./charts/barras";
export {
	BarrasHorizontais,
	type BarrasHorizontaisProps,
	type Fatia,
} from "./charts/barras-horizontais";
export { type Escala, escalaDe, topoRedondo, totaisPorPosicao } from "./charts/escala";
export {
	COR_DE_OUTROS,
	corDa,
	MAX_SERIES,
	PALETA,
	pintar,
	type SerieCrua,
	type SeriePintada,
} from "./charts/paleta";
export { Moldura } from "./moldura";
