import { describe, expect, it } from "vitest";
import { SENSITIVE_TERMS } from "../privacy/terms";
import {
	assuntoCitavel,
	nomeApresentavel,
	primeiroNome,
	referenciaDaMensagem,
} from "./privacidade";

describe("o nome apresentável", () => {
	it("tira o jargão entre parênteses e devolve o apelido", () => {
		/** O critério, literal. */
		expect(nomeApresentavel("TOXINA BOTULINICA - BOTOX (APLIC)")).toBe("Botox");
	});

	it("devolve os acentos", () => {
		expect(nomeApresentavel("RADIOFREQUENCIA")).toBe("Radiofrequência");
		expect(nomeApresentavel("DRENAGEM LINFATICA")).toBe("Drenagem Linfática");
	});

	it("preposição no meio fica minúscula", () => {
		/** "Drenagem Linfática De Membros" soa a etiqueta de sistema. */
		expect(nomeApresentavel("LIMPEZA DE PELE")).toBe("Limpeza de Pele");
	});

	it("a primeira palavra nunca fica minúscula", () => {
		expect(nomeApresentavel("DE PELE")).toBe("De Pele");
	});

	it("sigla que já está em caixa alta continua", () => {
		expect(nomeApresentavel("MPT FACIAL")).toBe("MPT Facial");
	});

	it("caixa estranha é normalizada", () => {
		expect(nomeApresentavel("pEELiNG QuImIcO")).toBe("Peeling Quimico");
	});

	it("espaço sobrando não vira palavra vazia", () => {
		expect(nomeApresentavel("  LASER   CO2  ")).toBe("Laser Co2");
	});
});

describe("o assunto que pode ser citado", () => {
	it("serviço comum vira assunto", () => {
		const r = assuntoCitavel(["RADIOFREQUENCIA"]);
		expect(r.assunto).toBe("Radiofrequência");
		expect(r.tinhaSensivel).toBe(false);
	});

	it("cliente só de tratamento sensível não tem assunto", () => {
		/**
		 * O critério da tarefa. Mensagem de WhatsApp aparece na tela de bloqueio
		 * e pode ser lida por outra pessoa.
		 */
		const r = assuntoCitavel(["EMAGRECIMENTO", "TIRZEPATIDA 5MG"]);
		expect(r.assunto).toBeNull();
		expect(r.tinhaSensivel).toBe(true);
		expect(r.termos.length).toBeGreaterThan(0);
	});

	it("com sensível e comum juntos, cita o comum", () => {
		const r = assuntoCitavel(["SEMAGLUTIDA", "RADIOFREQUENCIA"]);
		expect(r.assunto).toBe("Radiofrequência");
		expect(r.tinhaSensivel).toBe(true);
	});

	it("rótulo de plano é pulado, não bloqueia", () => {
		/** "Lembrei do seu plano anual" não diz nada a quem recebe. */
		const r = assuntoCitavel(["PLANO ANUAL", "SESSAO 3/10", "LIMPEZA DE PELE"]);
		expect(r.assunto).toBe("Limpeza de Pele");
		expect(r.tinhaSensivel).toBe(false);
	});

	it("só rótulos genéricos não viram assunto", () => {
		expect(assuntoCitavel(["PLANO ANUAL", "SESSÃO 3/10"]).assunto).toBeNull();
	});

	it("lista vazia devolve assunto nulo, sem explodir", () => {
		expect(assuntoCitavel([])).toEqual({ assunto: null, tinhaSensivel: false, termos: [] });
	});

	it("a ordem manda: o primeiro citável ganha", () => {
		expect(assuntoCitavel(["PEELING", "RADIOFREQUENCIA"]).assunto).toBe("Peeling");
	});

	it("todo termo da lista de fato bloqueia", () => {
		/**
		 * A lista mora em `privacy/terms.ts` e é importada, não redeclarada. Este
		 * teste é o que garante que ela continua ligada: um termo que entrar lá e
		 * não bloquear aqui é a divergência que a Task 32 existe para evitar.
		 */
		for (const t of SENSITIVE_TERMS) {
			expect(assuntoCitavel([`SERVICO ${t}`]).assunto).toBeNull();
		}
	});
});

describe("a referência na mensagem", () => {
	it("usa 'tratamento de X' para não errar concordância", () => {
		/**
		 * "seu botox" e "sua radiofrequência" exigiriam saber o gênero de cada
		 * nome, e errar o gênero numa mensagem para cliente é pior que a frase
		 * mais longa.
		 */
		expect(referenciaDaMensagem("Radiofrequência")).toBe(
			"lembrei do seu tratamento de Radiofrequência",
		);
	});

	it("sem assunto, cai para a frase que funciona sempre", () => {
		expect(referenciaDaMensagem(null)).toBe("lembrei de você");
	});

	it("a frase de fallback não menciona tratamento nenhum", () => {
		expect(referenciaDaMensagem(null)).not.toMatch(/tratamento/);
	});
});

describe("o primeiro nome", () => {
	it("é só o primeiro", () => {
		/** Nome completo numa mensagem de WhatsApp soa a cobrança de banco. */
		expect(primeiroNome("Ana Paula Souza")).toBe("Ana");
	});

	it("normaliza a caixa", () => {
		expect(primeiroNome("MARIA DA SILVA")).toBe("Maria");
	});

	it("nome com hífen mantém as duas maiúsculas", () => {
		/** "Ana-clara" é o detalhe que faz a cliente perceber que foi um robô. */
		expect(primeiroNome("ANA-CLARA SOUZA")).toBe("Ana-Clara");
	});

	it("nome vazio devolve vazio, não undefined", () => {
		/** `"".split(/\s+/)` devolve `[""]`, e um `?? "Cliente"` nunca dispararia. */
		expect(primeiroNome("")).toBe("");
		expect(primeiroNome("   ")).toBe("");
	});
});
