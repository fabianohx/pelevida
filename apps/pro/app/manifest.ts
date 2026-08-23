import type { MetadataRoute } from "next";

/**
 * O manifesto que faz a tela virar app na home do celular.
 *
 * `display: "standalone"` tira a barra do navegador — o que importa aqui não é
 * estética: em tela cheia sobram os 60px que separam ver três atendimentos de
 * ver dois, e a lista é lida de relance entre uma cliente e outra.
 */
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Pelevia · Atendimento",
		short_name: "Pelevia",
		description: "O dia da profissional: a lista, marcar feito e a foto.",
		start_url: "/hoje",
		display: "standalone",
		orientation: "portrait",
		background_color: "#ffffff",
		theme_color: "#ffffff",
		lang: "pt-BR",
		icons: [{ src: "/icone.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
	};
}
