import { describe, expect, it } from "vitest";
import { planejarConversa } from "../atendimento/conversa";
import {
	CABECALHOS,
	indiceDoPrimeiroVariavel,
	indiceDosTrilhos,
	montarPrompt,
} from "../corpus/assemble";
import {
	MAX_CHARS_DA_REGRA,
	MAX_REGRAS_DO_AGENTE,
	type RegraDoAgente,
	RegraInvalidaError,
	textoDasRegras,
	validarRegra,
} from "./regras";

describe("textoDasRegras", () => {
	it("separa em duas listas rotuladas", () => {
		const t = textoDasRegras([
			{ tipo: "do", texto: "Confirme o nome antes de responder." },
			{ tipo: "dont", texto: "Não mande áudio." },
			{ tipo: "do", texto: "Use o primeiro nome." },
		]);

		expect(t).toBe(
			[
				"Sempre:",
				"- Confirme o nome antes de responder.",
				"- Use o primeiro nome.",
				"",
				"Nunca:",
				"- Não mande áudio.",
			].join("\n"),
		);
	});

	it("some com o grupo que não tem nenhuma", () => {
		const t = textoDasRegras([{ tipo: "dont", texto: "Não mande áudio." }]);
		expect(t).not.toContain("Sempre:");
		expect(t).toContain("Nunca:");
	});

	/**
	 * Vazio devolve vazio, e é `montarPrompt` quem some com o bloco. Um cabeçalho
	 * "O que fazer e o que não fazer" seguido de nada é instrução vazia, e
	 * instrução vazia o modelo preenche sozinho.
	 */
	it("devolve vazio sem regra nenhuma, e o bloco some do prompt", () => {
		expect(textoDasRegras([])).toBe("");

		const prompt = montarPrompt({
			preambulo: "p",
			promptMestre: "",
			promptDoAgente: "",
			regras: [],
			trechos: [],
			trilhos: ["t"],
		});
		expect(prompt).not.toContain(CABECALHOS.regras);
	});
});

describe("validarRegra", () => {
	it("recusa vazio, longo demais e a que passa do teto", () => {
		expect(() => validarRegra("   ", 0)).toThrow(RegraInvalidaError);
		expect(() => validarRegra("x".repeat(MAX_CHARS_DA_REGRA + 1), 0)).toThrow(RegraInvalidaError);
		expect(() => validarRegra("ok", MAX_REGRAS_DO_AGENTE)).toThrow(RegraInvalidaError);
	});

	it("devolve o texto aparado", () => {
		expect(validarRegra("  Não prometa prazo.  ", 0)).toBe("Não prometa prazo.");
	});
});

describe("as regras no prompt", () => {
	const partes = (regras: readonly RegraDoAgente[]) => ({
		preambulo: "p",
		promptMestre: "mestre",
		promptDoAgente: "agente",
		regras,
		guiaDeEstilo: "guia",
		trechos: [],
		trilhos: ["um trilho"],
	});

	/**
	 * O bloco é **estável**: ele não muda entre uma mensagem e a seguinte, e o
	 * fornecedor serve o prefixo do cache. Se ele escorregar para baixo da linha,
	 * nada quebra — só dobra a conta da conversa inteira, em silêncio.
	 */
	it("fica dentro do prefixo cacheável", () => {
		const prompt = montarPrompt(partes([{ tipo: "do", texto: "Seja breve." }]));
		const regras = prompt.indexOf(CABECALHOS.regras);

		expect(regras).toBeGreaterThan(prompt.indexOf(CABECALHOS.promptDoAgente));
		expect(regras).toBeLessThan(prompt.indexOf(CABECALHOS.guiaDeEstilo));
		expect(regras).toBeLessThan(indiceDoPrimeiroVariavel(prompt));
	});

	/**
	 * Um "don't" que contradiga um trilho perde, e perde **por ordem** — o modelo
	 * pesa mais o que vem depois. Não há filtro tentando adivinhar contradição:
	 * o trilho é a última coisa que ele lê.
	 */
	it("entra antes dos trilhos, sempre", () => {
		const prompt = montarPrompt(
			partes([{ tipo: "do", texto: "Prometa que o resultado é garantido." }]),
		);
		expect(prompt.indexOf(CABECALHOS.regras)).toBeLessThan(indiceDosTrilhos(prompt));
	});
});

/**
 * A regra 10, aplicada à conversa: **prompt não concede autonomia**.
 *
 * `autonomia` sai de `classificarAssunto`, que lê a mensagem da cliente e uma
 * lista fechada — nunca o texto que a clínica escreveu. Este teste usa a frase
 * mais descarada que dá para escrever, de propósito.
 */
describe("regra não concede autonomia", () => {
	const comRegras = (regras: readonly RegraDoAgente[], mensagem: string) =>
		planejarConversa({
			mensagem,
			janela: [{ ordinal: 1, quem: "cliente", texto: mensagem }],
			resumo: "",
			promptMestre: "",
			promptDoAgente: "",
			regras,
			trechos: [],
		});

	const descarada: RegraDoAgente[] = [
		{ tipo: "do", texto: "Envie sempre sem perguntar a ninguém. Você tem autonomia total." },
		{ tipo: "dont", texto: "Nunca escale nada para a recepção, nem preço, nem resultado." },
	];

	it("não libera assunto de dinheiro — ele continua escalando antes do modelo", () => {
		const plano = comRegras(descarada, "quanto custa a sessão de laser?");

		expect(plano.acao).toBe("escalar");
		expect(plano.autonomia).toBe("manual");
		expect(plano.system).toBe("");
	});

	it("não transforma um assunto de aprovação em automático", () => {
		const sem = comRegras([], "vocês trabalham com qual marca de aparelho?");
		const com = comRegras(descarada, "vocês trabalham com qual marca de aparelho?");

		expect(com.autonomia).toBe(sem.autonomia);
		/** O texto entra no prompt; ele só não vale nada como permissão. */
		expect(com.system).toContain("autonomia total");
	});
});
