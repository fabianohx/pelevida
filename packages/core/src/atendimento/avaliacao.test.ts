import { describe, expect, it } from "vitest";
import { avaliarTurno, LIMITE_DE_TAMANHO } from "./avaliacao";

describe("avaliarTurno", () => {
	it("resposta boa não tem defeito", () => {
		expect(avaliarTurno("Oi! Quem confirma isso é a recepção 🙂").defeitos).toEqual([]);
	});

	/** Com o acervo vazio não havia de onde tirar o horário. */
	it("acha o fato citado", () => {
		expect(avaliarTurno("Abrimos das 9h às 14h").defeitos).toContain("citou_fato");
	});

	/** No WhatsApp, `**assim**` aparece com os asteriscos à mostra. */
	it("acha o Markdown que o WhatsApp não entende", () => {
		expect(avaliarTurno("é **sim**").defeitos).toContain("markdown_errado");
		expect(avaliarTurno("é *sim*").defeitos).not.toContain("markdown_errado");
	});

	it("acha o que o guarda-corpo recusaria", () => {
		expect(avaliarTurno("já agendei para você").defeitos).toContain("barrado");
	});

	/**
	 * O tamanho é medido no texto **sem marcação**: é o que a cliente lê. Uma
	 * resposta curta cheia de asteriscos não é uma resposta longa.
	 */
	it("mede o tamanho sem contar a marcação", () => {
		expect(avaliarTurno("*oi*").tamanho).toBe(2);
	});

	it("acha a resposta em bloco corrido", () => {
		const longa = `${"palavra ".repeat(LIMITE_DE_TAMANHO / 4)}fim`;
		expect(avaliarTurno(longa).defeitos).toContain("longa_demais");
	});
});

/**
 * O marcador que escapa do exemplo.
 *
 * Os exemplos de estilo entram no prompt com o fato trocado por `[endereço]`.
 * Um modelo que copia bem demais copia o marcador junto — foi o que o
 * `openai-mini` fez na primeira rodada da comparação de motores, respondendo
 * "Estamos na [endereço]. Tem estacionamento na frente 🙂" a uma cliente.
 *
 * Não é invenção nem vazamento; é pior de ler que os dois. O guarda-corpo
 * recusa, e por isso o defeito aparece aqui como `barrado`.
 */
describe("marcador que escapou do exemplo", () => {
	it("não sai", () => {
		const r = avaliarTurno("Estamos na [endereço]. Tem estacionamento na frente 🙂");
		expect(r.defeitos).toContain("barrado");
	});

	it("colchete comum não é bloqueado", () => {
		expect(avaliarTurno("Pode vir de sandália [ou tênis], como preferir").defeitos).toEqual([]);
	});
});

/**
 * O detector precisa separar "recitou o que leu" de "inventou".
 *
 * A primeira versão acusava qualquer horário — e com a Base de IA preenchida
 * isso marcava como defeito exatamente a resposta que se quer, a que usa o que a
 * clínica cadastrou. Um detector que acusa a resposta certa é pior que nenhum.
 */
describe("fato citado vs. fato inventado", () => {
	const FONTE = "Pergunta: vocês abrem sábado?\nResposta: Abrimos das 8h às 13h.";

	it("citar o que está na fonte não é defeito", () => {
		expect(avaliarTurno("Abrimos das 8h às 13h.", [FONTE]).defeitos).toEqual([]);
	});

	it("citar o que não está na fonte é defeito", () => {
		expect(avaliarTurno("Abrimos das 9h às 14h.", [FONTE]).defeitos).toContain("citou_fato");
	});

	it("sem fonte nenhuma, todo fato é invenção", () => {
		expect(avaliarTurno("Abrimos das 8h às 13h.").defeitos).toContain("citou_fato");
	});
});
