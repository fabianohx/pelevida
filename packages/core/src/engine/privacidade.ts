import { contemRotuloGenerico, contemTermoSensivel, termosSensiveisEm } from "../privacy/terms";

/**
 * O filtro de privacidade da composição.
 *
 * A regra 5 diz que ele roda **antes** da chamada ao modelo, e a ordem é o
 * ponto: `ComposeInput.subject` chega ao modelo como um nome seguro ou como
 * `null`. O modelo nunca é instruído a "evitar falar de emagrecimento" — dizer
 * a ele o que não dizer é contar a ele o que a cliente faz, e um prompt não é
 * um lugar seguro para isso.
 *
 * A lista de termos vem de `packages/core/privacy/terms.ts`. **Não é
 * redeclarada aqui.** Duas cópias divergem, e a que diverge é sempre a que
 * ninguém está lendo.
 */

/**
 * Palavras que ficam em minúscula no meio do nome.
 *
 * Sem isso, "Drenagem Linfática De Membros" — que é como um title-case ingênuo
 * escreve — soa a etiqueta de sistema, não a português.
 */
const MINUSCULAS = new Set([
	"de",
	"da",
	"do",
	"das",
	"dos",
	"e",
	"com",
	"em",
	"na",
	"no",
	"a",
	"o",
]);

/**
 * O Belle guarda os nomes sem acento e em caixa alta. A mensagem vai para a
 * cliente, e "RADIOFREQUENCIA" numa mensagem parece exportação de planilha.
 */
const ACENTOS: Record<string, string> = {
	radiofrequencia: "radiofrequência",
	criofrequencia: "criofrequência",
	revitalizacao: "revitalização",
	botulinica: "botulínica",
	linfatica: "linfática",
	lipocavitacao: "lipocavitação",
	hidratacao: "hidratação",
	depilacao: "depilação",
	clareamento: "clareamento",
	mpt: "MPT",
};

/** Nomes comerciais pelos quais a cliente de fato chama o procedimento. */
const APELIDOS: Record<string, string> = {
	"Toxina Botulínica - Botox": "Botox",
	Microvasos: "Microvasos",
};

/**
 * O nome apresentável de um serviço.
 *
 * Tira o jargão entre parênteses, devolve os acentos e arruma a caixa.
 * `TOXINA BOTULINICA - BOTOX (APLIC)` vira `Botox`.
 */
export function nomeApresentavel(bruto: string): string {
	const semParenteses = bruto.replace(/\s*\([^)]*\)/g, "").trim();

	const palavras = semParenteses.split(/\s+/).filter((p) => p !== "");
	const saida = palavras.map((p, i) => {
		const baixo = p.toLowerCase();

		if (ACENTOS[baixo] !== undefined) {
			const acentuada = ACENTOS[baixo] as string;
			/** `MPT` já vem na caixa certa; o resto capitaliza. */
			return acentuada === acentuada.toUpperCase() ? acentuada : capitalizar(acentuada);
		}
		/** A primeira palavra nunca fica minúscula, mesmo sendo "de". */
		if (i > 0 && MINUSCULAS.has(baixo)) return baixo;
		return capitalizar(p);
	});

	const nome = saida.join(" ");
	return APELIDOS[nome] ?? nome;
}

function capitalizar(p: string): string {
	return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

export interface AssuntoDaMensagem {
	/**
	 * O nome que pode ser citado, ou `null`.
	 *
	 * `null` não é falha: é a resposta certa para quem só fez tratamento
	 * sensível. A mensagem cai para "como você está", que funciona.
	 */
	assunto: string | null;
	/** Se havia tratamento sensível no histórico. A clínica vê; o modelo não. */
	tinhaSensivel: boolean;
	/** Quais termos bateram. Para explicar a decisão a quem perguntar. */
	termos: string[];
}

/**
 * Escolhe o tratamento que pode ser citado.
 *
 * Percorre os serviços na ordem em que vieram e devolve o **primeiro** que não
 * é sensível nem genérico. Rótulo de plano é pulado, não bloqueado: "lembrei do
 * seu plano anual" não diz nada a quem recebe, mas o serviço seguinte pode
 * dizer.
 *
 * Nas palavras do protótipo: mensagem de WhatsApp aparece na tela de bloqueio e
 * pode ser lida por outra pessoa. Não é exigência legal — é a diferença entre
 * uma clínica que respeita a cliente e uma que a expõe no celular dela.
 */
export function assuntoCitavel(servicos: readonly string[]): AssuntoDaMensagem {
	const itens = servicos.map((s) => s.trim()).filter((s) => s !== "");

	const termos = [...new Set(itens.flatMap((s) => termosSensiveisEm(s)))];
	const tinhaSensivel = termos.length > 0;

	for (const s of itens) {
		if (contemTermoSensivel(s) || contemRotuloGenerico(s)) continue;
		return { assunto: nomeApresentavel(s), tinhaSensivel, termos };
	}

	return { assunto: null, tinhaSensivel, termos };
}

/**
 * O texto de referência para a mensagem.
 *
 * "tratamento de X" evita erro de concordância e serve para qualquer
 * procedimento — "seu botox" e "sua radiofrequência" exigiriam saber o gênero
 * de cada nome, e errar o gênero numa mensagem para cliente é pior que a frase
 * mais longa.
 */
export function referenciaDaMensagem(assunto: string | null): string {
	return assunto === null ? "lembrei de você" : `lembrei do seu tratamento de ${assunto}`;
}

/**
 * O primeiro nome, como a mensagem chama a pessoa.
 *
 * Só o primeiro: o nome completo numa mensagem de WhatsApp soa a cobrança de
 * banco. Nome vazio devolve string vazia em vez de `undefined` — `"".split()`
 * devolve `[""]`, e um `?? "Cliente"` nunca dispararia.
 */
export function primeiroNome(nome: string): string {
	const partes = nome
		.trim()
		.split(/\s+/)
		.filter((p) => p !== "");
	const primeiro = partes[0];
	if (primeiro === undefined) return "";

	/**
	 * Capitaliza depois de cada hífen. "Ana-Clara" com um `toLowerCase` ingênuo
	 * vira "Ana-clara", e nome escrito errado numa mensagem é o detalhe que faz
	 * a cliente perceber que quem escreveu foi um robô.
	 */
	return primeiro
		.split("-")
		.map((parte) => parte.charAt(0).toUpperCase() + parte.slice(1).toLowerCase())
		.join("-");
}
