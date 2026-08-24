import { describe, expect, it } from "vitest";
import {
	converterValor,
	type DefinicaoDeCampo,
	lerValor,
	MAX_CHARS_DO_TEXTO,
	mesmoRotulo,
	simularTrocaDeTipo,
	textoDoValor,
	trocaPrecisaDeConfirmacao,
	validarDefinicao,
	validarValores,
} from "./campos";

/**
 * Campos personalizados.
 *
 * O que estes testes protegem não é a digitação — é o dado que já está gravado.
 * Um campo vive anos, e quase todo jeito de errar aqui apaga em silêncio o que
 * uma clínica preencheu ao longo desses anos.
 */

function def(p: Partial<DefinicaoDeCampo> & Pick<DefinicaoDeCampo, "id" | "tipo">) {
	return {
		rotulo: p.id,
		opcoes: [],
		obrigatorio: false,
		clinico: false,
		visivelParaAgente: false,
		posicao: 0,
		arquivadoEm: null,
		...p,
	} as DefinicaoDeCampo;
}

describe("definição nova", () => {
	it("aceita o caso comum", () => {
		const r = validarDefinicao({ rotulo: "Tipo de pele", tipo: "escolha", opcoes: "I\nII\nIII" });
		expect(r).toMatchObject({
			ok: true,
			valor: { rotulo: "Tipo de pele", tipo: "escolha", opcoes: ["I", "II", "III"] },
		});
	});

	it("escolha sem opção é campo que não aceita nada", () => {
		const r = validarDefinicao({ rotulo: "Fototipo", tipo: "escolha", opcoes: "  \n " });
		expect((r as { erros: Record<string, string> }).erros.opcoes).toBeTruthy();
	});

	it("opção repetida é recusada", () => {
		const r = validarDefinicao({ rotulo: "Fototipo", tipo: "escolha", opcoes: "I\nII\nI" });
		expect((r as { erros: Record<string, string> }).erros.opcoes).toMatch(/repetid/i);
	});

	it("nome já em uso é recusado, ignorando acento e caixa", () => {
		const r = validarDefinicao({ rotulo: "  indicacao ", tipo: "texto" }, ["Indicação"]);
		expect((r as { erros: Record<string, string> }).erros.rotulo).toMatch(/já existe/i);
	});

	/**
	 * O nome só é único entre os **ativos**. Arquivar e recriar com o mesmo nome
	 * é legítimo agora que os valores ficam presos ao campo antigo pelo `id` — o
	 * problema de ressuscitar valor debaixo de definição nova morreu com o
	 * formato anterior.
	 */
	it("nome de campo arquivado pode ser reaproveitado", () => {
		expect(validarDefinicao({ rotulo: "Indicação", tipo: "texto" }, [])).toMatchObject({
			ok: true,
		});
	});

	it("opções somem em campo que não é escolha", () => {
		const r = validarDefinicao({ rotulo: "Indicação", tipo: "texto", opcoes: "a\nb" });
		expect(r).toMatchObject({ ok: true, valor: { opcoes: [] } });
	});

	it("tipo desconhecido é recusado", () => {
		expect(validarDefinicao({ rotulo: "X", tipo: "arquivo" })).toMatchObject({ ok: false });
	});

	/**
	 * Dado que a recepção não pode ler também não vai para um modelo. O banco
	 * recusa o par; aqui é para a clínica ler uma frase em vez de um erro de
	 * restrição.
	 */
	it("clínico e visível para agente não convivem", () => {
		const r = validarDefinicao({
			rotulo: "Alergias",
			tipo: "texto",
			clinico: true,
			visivelParaAgente: true,
		});
		expect((r as { erros: Record<string, string> }).erros.clinico).toMatch(/nunca vai/i);
	});

	it("visível para agente é falso quando ninguém marca", () => {
		expect(validarDefinicao({ rotulo: "Indicação", tipo: "texto" })).toMatchObject({
			ok: true,
			valor: { visivelParaAgente: false },
		});
	});
});

describe("valores de uma cliente", () => {
	const pele = def({ id: "f1", tipo: "escolha", opcoes: ["I", "II", "III"] });
	const sessoes = def({ id: "f2", tipo: "numero" });
	const inicio = def({ id: "f3", tipo: "data" });
	const indicacao = def({ id: "f4", tipo: "texto", obrigatorio: true, rotulo: "Indicação" });

	it("converte cada tipo e descarta o vazio", () => {
		const r = validarValores([pele, sessoes, inicio, indicacao], {
			f1: "II",
			f2: "3",
			f3: "2026-03-01",
			f4: "Márcia",
		});
		expect(r).toMatchObject({
			ok: true,
			valores: { f1: "II", f2: 3, f3: "2026-03-01", f4: "Márcia" },
		});
	});

	it("campo vazio some em vez de virar string vazia", () => {
		expect(validarValores([sessoes], { f2: "  " })).toMatchObject({ ok: true, valores: {} });
	});

	it("obrigatório vazio é rejeitado", () => {
		expect(validarValores([indicacao], {})).toMatchObject({
			ok: false,
			rejeicoes: [{ campo: "f4", motivo: "faltando" }],
		});
	});

	/** `Number("três")` é `NaN`, e `NaN` estoura no `numeric` do Postgres. */
	it("número que não é número é rejeitado", () => {
		expect(validarValores([sessoes], { f2: "três" })).toMatchObject({
			ok: false,
			rejeicoes: [{ motivo: "tipo_errado" }],
		});
	});

	it("aceita vírgula decimal", () => {
		expect(validarValores([sessoes], { f2: "2,5" })).toMatchObject({
			ok: true,
			valores: { f2: 2.5 },
		});
	});

	it("escolha fora da lista é rejeitada", () => {
		expect(validarValores([pele], { f1: "IX" })).toMatchObject({
			ok: false,
			rejeicoes: [{ motivo: "opcao_invalida" }],
		});
	});

	it("data mal formada é rejeitada", () => {
		expect(validarValores([inicio], { f3: "01/03/2026" })).toMatchObject({
			ok: false,
			rejeicoes: [{ motivo: "tipo_errado" }],
		});
	});

	it("id que não é campo nenhum é rejeitado", () => {
		expect(validarValores([sessoes], { f9: "x" })).toMatchObject({
			ok: false,
			rejeicoes: [{ campo: "f9", motivo: "campo_desconhecido" }],
		});
	});

	it("texto longo demais é rejeitado", () => {
		const r = validarValores([def({ id: "f5", tipo: "texto" })], {
			f5: "a".repeat(MAX_CHARS_DO_TEXTO + 1),
		});
		expect(r).toMatchObject({ ok: false, rejeicoes: [{ motivo: "tipo_errado" }] });
	});

	/**
	 * Ignorar o campo arquivado faria o formulário parecer ter salvo. O valor
	 * antigo continua visível na ficha, o que torna a mentira convincente.
	 */
	it("campo arquivado é rejeitado, não ignorado", () => {
		const velho = def({ id: "f6", tipo: "texto", arquivadoEm: new Date() });
		expect(validarValores([velho], { f6: "x" })).toMatchObject({
			ok: false,
			rejeicoes: [{ motivo: "campo_arquivado" }],
		});
	});

	it("arquivado obrigatório não é cobrado", () => {
		const velho = def({ id: "f6", tipo: "texto", obrigatorio: true, arquivadoEm: new Date() });
		expect(validarValores([velho], {})).toMatchObject({ ok: true, valores: {} });
	});
});

describe("ler o que já está no banco", () => {
	/**
	 * Mais tolerante que a escrita, de propósito: a clínica remove uma opção da
	 * lista e o valor de quem respondeu aquilo continua no banco — e tem que
	 * continuar aparecendo na ficha.
	 */
	it("escolha removida da lista continua legível", () => {
		expect(lerValor("escolha", "VI")).toBe("VI");
		expect(converterValor("escolha", "VI", ["I", "II"])).toBeUndefined();
	});

	it("número que voltou como texto é descartado", () => {
		expect(lerValor("numero", "três")).toBeUndefined();
		expect(lerValor("numero", 3)).toBe(3);
	});

	it("data em formato estranho é descartada", () => {
		expect(lerValor("data", "01/03/2026")).toBeUndefined();
	});
});

describe("trocar o tipo é uma migração de dado", () => {
	const valores = [
		{ clientId: "c1", nomeDaCliente: "Ana Souza", valor: "3" },
		{ clientId: "c2", nomeDaCliente: "Bia Lima", valor: "5" },
		{ clientId: "c3", nomeDaCliente: "Cláudia Reis", valor: "muitas" },
	];

	it("mostra o que converte e o que se perde, com nome e valor", () => {
		const s = simularTrocaDeTipo(valores, { tipo: "numero", opcoes: [] }, "texto");
		expect(s.total).toBe(3);
		expect(s.convertidos).toEqual([
			{ clientId: "c1", valor: 3 },
			{ clientId: "c2", valor: 5 },
		]);
		expect(s.perdas).toEqual([
			{ clientId: "c3", nomeDaCliente: "Cláudia Reis", valorAtual: "muitas" },
		]);
	});

	/**
	 * O valor perdido é mostrado **como está hoje**, e não como o destino o
	 * veria. É o que a clínica precisa para decidir se corrige à mão antes.
	 */
	it("a perda mostra o valor no formato de origem", () => {
		const s = simularTrocaDeTipo(
			[{ clientId: "c1", nomeDaCliente: "Ana", valor: "2026-03-01" }],
			{ tipo: "numero", opcoes: [] },
			"data",
		);
		expect(s.perdas[0]?.valorAtual).toBe("01/03/2026");
	});

	it("texto para escolha perde quem respondeu fora da lista nova", () => {
		const s = simularTrocaDeTipo(
			[
				{ clientId: "c1", nomeDaCliente: "Ana", valor: "Instagram" },
				{ clientId: "c2", nomeDaCliente: "Bia", valor: "amiga" },
			],
			{ tipo: "escolha", opcoes: ["Instagram", "Google"] },
			"texto",
		);
		expect(s.convertidos).toHaveLength(1);
		expect(s.perdas.map((p) => p.valorAtual)).toEqual(["amiga"]);
	});

	it("número para texto não perde ninguém", () => {
		const s = simularTrocaDeTipo(
			[{ clientId: "c1", nomeDaCliente: "Ana", valor: 3 }],
			{ tipo: "texto", opcoes: [] },
			"numero",
		);
		expect(s.perdas).toEqual([]);
		expect(s.convertidos).toEqual([{ clientId: "c1", valor: "3" }]);
	});

	/** Diálogo que sempre aparece é diálogo que ninguém lê. */
	it("só pede confirmação quando alguma ficha perde valor", () => {
		const semPerda = simularTrocaDeTipo(
			valores.slice(0, 2),
			{ tipo: "numero", opcoes: [] },
			"texto",
		);
		const comPerda = simularTrocaDeTipo(valores, { tipo: "numero", opcoes: [] }, "texto");
		expect(trocaPrecisaDeConfirmacao(semPerda)).toBe(false);
		expect(trocaPrecisaDeConfirmacao(comPerda)).toBe(true);
	});

	it("campo que ninguém preencheu troca sem cerimônia", () => {
		const s = simularTrocaDeTipo([], { tipo: "data", opcoes: [] }, "texto");
		expect(trocaPrecisaDeConfirmacao(s)).toBe(false);
		expect(s.total).toBe(0);
	});
});

describe("miudezas que quebram tela", () => {
	it("data sai em português", () => {
		expect(textoDoValor({ tipo: "data" }, "2026-03-01")).toBe("01/03/2026");
	});

	it("data torta sai como veio, e não como undefined", () => {
		expect(textoDoValor({ tipo: "data" }, "2026")).toBe("2026");
	});

	it("ausente vira travessão", () => {
		expect(textoDoValor({ tipo: "texto" }, undefined)).toBe("—");
	});

	it.each([
		["Indicação", "indicacao", true],
		["  TIPO DE PELE ", "Tipo de pele", true],
		["Indicação", "Indicações", false],
	])("mesmoRotulo(%s, %s) = %s", (a, b, esperado) => {
		expect(mesmoRotulo(a, b)).toBe(esperado);
	});
});
