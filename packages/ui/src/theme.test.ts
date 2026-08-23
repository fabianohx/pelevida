import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * `core.css` é a fonte da verdade dos valores; `theme.css` só decide o nome
 * que cada valor recebe dentro do Tailwind. Este teste existe para que os dois
 * não se separem em silêncio — que é exatamente como um design system morre.
 */

const raiz = new URL("../../../", import.meta.url);
const ler = (rel: string) => readFileSync(fileURLToPath(new URL(rel, raiz)), "utf8");

/** Nome no core.css → nome no theme.css. Todo token do core aparece aqui. */
const MAPA: Record<string, string> = {
	primary: "color-primary",
	"primary-active": "color-primary-active",
	"primary-disabled": "color-primary-disabled",
	error: "color-error",
	"error-hover": "color-error-hover",
	luxe: "color-luxe",
	plus: "color-plus",

	ink: "color-ink",
	// `--body` vira `ink-body`: `--color-body` colidiria com `--text-body`.
	body: "color-ink-body",
	muted: "color-muted",
	"muted-soft": "color-muted-soft",

	hairline: "color-hairline",
	"hairline-soft": "color-hairline-soft",
	"border-strong": "color-border-strong",

	canvas: "color-canvas",
	"surface-soft": "color-surface-soft",
	"surface-card": "color-surface-card",
	"surface-strong": "color-surface-strong",

	"on-primary": "color-on-primary",
	"on-dark": "color-on-dark",
	"legal-link": "color-legal-link",
	star: "color-star",
	scrim: "color-scrim",

	c1: "color-chart-1",
	c2: "color-chart-2",
	c3: "color-chart-3",
	c4: "color-chart-4",
	c5: "color-chart-5",
	grid: "color-grid",
	axis: "color-axis",

	"r-none": "radius-none",
	"r-xs": "radius-xs",
	"r-sm": "radius-sm",
	"r-md": "radius-md",
	"r-lg": "radius-lg",
	"r-xl": "radius-xl",
	"r-full": "radius-full",

	"sp-xxs": "spacing-xxs",
	"sp-xs": "spacing-xs",
	"sp-sm": "spacing-sm",
	"sp-md": "spacing-md",
	"sp-base": "spacing-base",
	"sp-lg": "spacing-lg",
	"sp-xl": "spacing-xl",
	"sp-xxl": "spacing-xxl",
	"sp-section": "spacing-section",

	"row-compact": "spacing-row-compact",
	"row-default": "spacing-row-default",
	"row-roomy": "spacing-row-roomy",
	rail: "spacing-rail",

	font: "font-sans",

	"t-rating": "text-rating",
	"t-display-xl": "text-display-xl",
	"t-display-lg": "text-display-lg",
	"t-display-md": "text-display-md",
	"t-display-sm": "text-display-sm",
	"t-title": "text-title",
	"t-body": "text-body",
	"t-body-sm": "text-body-sm",
	"t-caption": "text-caption",
	"t-caption-sm": "text-caption-sm",
	"t-micro": "text-micro",
	"t-badge": "text-badge",
	"t-tag": "text-tag",

	shadow: "shadow-card",
	"shadow-lift": "shadow-lift",
	ease: "ease-standard",
};

/**
 * O que não é diferença de valor: espaço, maiúscula, aspas, `0px` contra `0`
 * e o zero à esquerda que o formatador de CSS põe em `.22`.
 */
const normalizar = (v: string) =>
	v
		.replace(/\s+/g, "")
		.replace(/'/g, '"')
		.replace(/(^|[^0-9a-z])\.(?=[0-9])/gi, "$10.")
		.replace(/\b0px\b/g, "0")
		/* `--font-sans` troca a primeira entrada da pilha por `var(--font-inter)`
		   para que o `next/font` consiga injetar o nome com hash dele. Mesma
		   pilha, primeira entrada indireta. */
		.replace("var(--font-inter)", '"Inter"')
		.toLowerCase();

/** Lê as declarações `--nome:valor` dentro dos blocos indicados. */
function tokens(css: string, blocos: RegExp): Map<string, string> {
	const achados = new Map<string, string>();
	for (const bloco of css.match(blocos) ?? []) {
		for (const m of bloco.matchAll(/--([a-z0-9-]+)\s*:\s*([^;}]+)/gi)) {
			const nome = m[1] ?? "";
			const valor = m[2] ?? "";
			if (nome.endsWith("-*") || valor.trim() === "initial") continue;
			if (nome === "font-inter") continue; // degrau da indireção, não é token do core
			achados.set(nome, normalizar(valor));
		}
	}
	return achados;
}

const doCore = tokens(ler(".fabs-orch/design/core.css"), /:root\s*\{[\s\S]*?\n\}/g);
const doTema = tokens(ler("packages/ui/theme.css"), /@theme\s*\{[\s\S]*?\n\}/g);

describe("theme.css espelha core.css", () => {
	it("o core.css tem os tokens que esperamos", () => {
		expect(doCore.size).toBeGreaterThan(0);
		expect(doTema.size).toBeGreaterThan(0);
	});

	it("todo token do core.css está mapeado", () => {
		const semMapa = [...doCore.keys()].filter((n) => !(n in MAPA));
		expect(semMapa, "token novo no core.css sem nome no theme.css").toEqual([]);
	});

	it("nenhum mapeamento aponta para token que sumiu do core.css", () => {
		const orfaos = Object.keys(MAPA).filter((n) => !doCore.has(n));
		expect(orfaos, "MAPA cita token que não existe mais no core.css").toEqual([]);
	});

	it.each([...Object.entries(MAPA)])("--%s vale o mesmo que --%s", (noCore, noTema) => {
		const esperado = doCore.get(noCore);
		if (esperado === undefined) return; // o teste acima já reporta o órfão
		expect(doTema.get(noTema), `--${noTema} ausente ou com valor diferente`).toBe(esperado);
	});
});

/**
 * O porte só cumpre a regra "raio, sombra e espaço reescritos ANTES de
 * qualquer componente" se a escala padrão do Tailwind tiver sido apagada.
 * Verificado no browser (bg-red-500, rounded-2xl, shadow-lg e companhia não
 * produzem nada mesmo presentes no fonte); este teste impede que alguém
 * apague uma linha `initial` sem perceber.
 */
describe("a escala padrão do Tailwind está apagada", () => {
	const tema = ler("packages/ui/theme.css");

	it.each([
		"color",
		"radius",
		"font",
		"text",
		"shadow",
		"inset-shadow",
		"drop-shadow",
		"text-shadow",
		"ease",
	])("--%s-* volta a initial", (ns) => {
		expect(tema).toContain(`--${ns}-*: initial;`);
	});

	it("a base de 4px do espaço fica de pé, porque é a mesma do core.css", () => {
		expect(tema).toMatch(/--spacing:\s*4px;/);
	});
});
