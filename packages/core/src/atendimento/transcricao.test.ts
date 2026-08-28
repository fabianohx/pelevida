import { describe, expect, it } from "vitest";
import { aindaTemDadoPessoal, anonimizar, MARCADORES_ANONIMOS } from "./anonimizar";
import { autoresDe, lerTranscricao, parearDialogos } from "./transcricao";

/**
 * O parser vale o que vale contra arquivo de verdade. Estas fixtures cobrem os
 * dois formatos que o WhatsApp exporta e as sujeiras que aparecem em qualquer
 * conversa longa — mídia, apagada, várias linhas, o marcador invisível do iOS.
 */

const IOS = `[24/08/2026, 09:12:03] ‎As mensagens e as chamadas são protegidas com a criptografia de ponta a ponta.
[24/08/2026, 09:12:31] Marina Duarte: oi, bom dia
[24/08/2026, 09:12:35] Marina Duarte: vocês abrem sábado?
[24/08/2026, 09:14:02] Clínica Ludmilla: Bom dia! Abrimos sim, das 9h às 14h.
[24/08/2026, 09:14:10] Clínica Ludmilla: Quer que eu veja um horário pra você?
[24/08/2026, 09:15:00] Marina Duarte: ‎<Mídia oculta>
[24/08/2026, 09:15:40] Marina Duarte: quero sim
quanto antes melhor
[24/08/2026, 09:16:12] Clínica Ludmilla: Perfeito, a recepção confirma e te retorna ainda hoje.`;

const ANDROID = `24/08/2026 09:12 - Marina: e o endereço, qual é?
24/08/2026 09:13 - Recepção: Ficamos na Rua das Palmeiras, 120, no Setor Bueno.
24/08/2026 09:14 - Marina: Esta mensagem foi apagada
24/08/2026 09:15 - Marina: tem estacionamento?
24/08/2026 09:16 - Recepção: Tem, na frente do prédio e é gratuito para clientes.`;

describe("lerTranscricao", () => {
	it("lê o formato do iOS", () => {
		const linhas = lerTranscricao(IOS);
		expect(linhas[0]).toEqual({ autor: "Marina Duarte", texto: "oi, bom dia" });
	});

	it("lê o formato do Android", () => {
		const linhas = lerTranscricao(ANDROID);
		expect(linhas[0]).toEqual({ autor: "Marina", texto: "e o endereço, qual é?" });
	});

	/** Linha solta é continuação. Tratá-la como nova daria um autor "quanto antes". */
	it("cola linha de continuação na mensagem anterior", () => {
		const linhas = lerTranscricao(IOS);
		const quero = linhas.find((l) => l.texto.startsWith("quero sim"));
		expect(quero?.texto).toBe("quero sim\nquanto antes melhor");
	});

	it("joga fora o que o WhatsApp escreveu sozinho", () => {
		const tudo = lerTranscricao(IOS)
			.map((l) => l.texto)
			.join(" ");
		expect(tudo).not.toContain("Mídia oculta");
		expect(tudo).not.toContain("criptografia");

		const android = lerTranscricao(ANDROID)
			.map((l) => l.texto)
			.join(" ");
		expect(android).not.toContain("apagada");
	});

	it("não inventa autor quando o arquivo é lixo", () => {
		expect(lerTranscricao("uma linha qualquer\noutra linha")).toEqual([]);
	});
});

describe("autoresDe", () => {
	/**
	 * O arquivo não diz qual lado é a clínica. Sem alguém escolher, o agente
	 * aprenderia a falar como a cliente — e o resultado ainda seria português
	 * razoável, então ninguém notaria.
	 */
	it("lista quem fala, do mais falante para o menos", () => {
		const autores = autoresDe(lerTranscricao(IOS));
		expect(autores.map((a) => a.nome)).toEqual(["Marina Duarte", "Clínica Ludmilla"]);
		expect(autores[0]?.mensagens).toBe(3);
	});
});

describe("parearDialogos", () => {
	const parear = (bruto: string, clinica: string) =>
		parearDialogos(lerTranscricao(bruto), { autorDaClinica: clinica });

	/**
	 * A atendente manda três balões e isso é **uma** resposta. Um exemplo por
	 * balão ensinaria o agente a responder por fragmentos soltos.
	 */
	it("colapsa mensagens seguidas do mesmo lado", () => {
		const { pares } = parear(IOS, "Clínica Ludmilla");
		const primeiro = pares[0];

		expect(primeiro?.pergunta).toContain("oi, bom dia");
		expect(primeiro?.pergunta).toContain("vocês abrem sábado?");
		expect(primeiro?.resposta).toContain("Abrimos sim");
		expect(primeiro?.resposta).toContain("Quer que eu veja");
	});

	it("classifica o par pelo assunto da pergunta", () => {
		const { pares } = parear(ANDROID, "Recepção");
		expect(pares.every((p) => p.classe === "seguro")).toBe(true);
	});

	it("tira o nome da cliente dos dois lados", () => {
		const bruto = `[24/08/2026, 09:00:00] Marina Duarte: aqui é a Marina Duarte
[24/08/2026, 09:01:00] Recepção: Oi Marina, tudo bem? Já vou verificar pra você.`;
		const { pares } = parear(bruto, "Recepção");

		expect(pares[0]?.pergunta).not.toContain("Marina");
		expect(pares[0]?.resposta).not.toContain("Marina");
		expect(pares[0]?.resposta).toContain(MARCADORES_ANONIMOS.cliente);
	});

	/** Regra 9: assunto sensível não vira exemplo. Não é guardar marcado — é não guardar. */
	it("descarta o par que fala de assunto sensível", () => {
		const bruto = `[24/08/2026, 09:00:00] Marina Duarte: vocês fazem algo pra gordura localizada?
[24/08/2026, 09:01:00] Recepção: Fazemos sim, temos protocolo pra isso.`;
		const { pares, descartados } = parear(bruto, "Recepção");

		expect(pares).toEqual([]);
		expect(descartados.sensivel).toBe(1);
	});

	it("descarta resposta curta demais para ensinar alguma coisa", () => {
		const bruto = `[24/08/2026, 09:00:00] Marina Duarte: tem horário amanhã?
[24/08/2026, 09:01:00] Recepção: sim`;
		const { pares, descartados } = parear(bruto, "Recepção");

		expect(pares).toEqual([]);
		expect(descartados.curtos).toBe(1);
	});

	it("ignora a clínica falando sozinha, sem pergunta antes", () => {
		const bruto = `[24/08/2026, 09:00:00] Recepção: Bom dia! Passando para lembrar do seu horário.`;
		expect(parear(bruto, "Recepção").pares).toEqual([]);
	});
});

describe("anonimizar", () => {
	it("troca telefone, CPF, e-mail e data de nascimento", () => {
		const texto = "me liga no (62) 99299-6208, cpf 123.456.789-09, ana@teste.com, nasci 10/05/1990";
		const saida = anonimizar(texto);

		expect(saida).toContain(MARCADORES_ANONIMOS.telefone);
		expect(saida).toContain(MARCADORES_ANONIMOS.cpf);
		expect(saida).toContain(MARCADORES_ANONIMOS.email);
		expect(saida).toContain(MARCADORES_ANONIMOS.data);
		expect(aindaTemDadoPessoal(saida)).toBe(false);
	});

	/**
	 * O teste roda sobre o texto **de saída**, não sobre a intenção: é a saída
	 * que vai para o prompt.
	 */
	it("não deixa sobrar dígito de telefone em nenhum formato comum", () => {
		for (const t of ["+55 62 99299-6208", "62992996208", "(62)99299-6208", "6299299 6208"]) {
			expect(aindaTemDadoPessoal(anonimizar(t)), t).toBe(false);
		}
	});

	/**
	 * O defeito que a primeira conversa de verdade revelou: uma cliente com
	 * "Bueno" no sobrenome apagava "Setor Bueno" do endereço da clínica, e o
	 * agente perdia onde ela fica.
	 */
	it("do cadastro, procura só o nome inteiro", () => {
		const saida = anonimizar("Estamos no Setor Bueno, perto da praça", {
			doCadastro: ["Fernanda Bueno"],
		});
		expect(saida).toContain("Setor Bueno");
	});

	it("do cadastro, ainda pega quem é citada pelo nome inteiro", () => {
		const saida = anonimizar("a Ana Souza também vem sábado", { doCadastro: ["Ana Souza"] });
		expect(saida).not.toContain("Ana Souza");
		expect(saida).toContain(MARCADORES_ANONIMOS.cliente);
	});

	/** De quem está falando ali, o primeiro nome sozinho é o caso comum. */
	it("de quem fala na conversa, procura cada parte do nome", () => {
		const saida = anonimizar("Oi Marina, tudo bem?", { interlocutores: ["Marina Duarte"] });
		expect(saida).not.toContain("Marina");
	});

	it("não confunde preposição de nome composto com nome", () => {
		expect(anonimizar("vou de manhã", { interlocutores: ["Maria de Souza"] })).toBe("vou de manhã");
	});

	it("é estável: a mesma entrada dá a mesma saída", () => {
		const t = "liga no (62) 99299-6208";
		expect(anonimizar(t)).toBe(anonimizar(t));
	});
});
