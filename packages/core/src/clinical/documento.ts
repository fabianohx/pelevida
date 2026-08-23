/**
 * Modelos de documento: termo de consentimento, contrato, plano de tratamento.
 *
 * A regra que dá nome à tarefa é uma: **o texto renderizado é congelado na
 * assinatura**. Guardar uma referência ao modelo faria a cliente que assinou o
 * termo de março ver o texto de setembro ao abrir o documento — e é justamente
 * o documento assinado que precisa não mudar.
 */

export type EspecieDeDocumento = "consent" | "contract" | "treatment_plan";

export const NOME_DA_ESPECIE: Record<EspecieDeDocumento, string> = {
	consent: "Termo de consentimento",
	contract: "Contrato",
	treatment_plan: "Plano de tratamento",
};

export interface ModeloDeDocumento {
	id: string;
	especie: EspecieDeDocumento;
	titulo: string;
	corpoMd: string;
	versao: number;
	ativo: boolean;
}

/** Os marcadores que o sistema sabe preencher. */
export const MARCADORES = [
	"cliente.nome",
	"cliente.cpf",
	"cliente.nascimento",
	"clinica.nome",
	"profissional.nome",
	"servico.nome",
	"data.hoje",
	"valor.total",
] as const;

export type Marcador = (typeof MARCADORES)[number];

export type ValoresDoDocumento = Partial<Record<Marcador, string>>;

const PADRAO_DE_MARCADOR = /\{\{\s*([a-z]+\.[a-z]+)\s*\}\}/g;

export interface MarcadorDesconhecido {
	marcador: string;
}

export interface MarcadorSemValor {
	marcador: Marcador;
}

export interface ConferenciaDoModelo {
	usados: Marcador[];
	desconhecidos: MarcadorDesconhecido[];
}

/**
 * Quais marcadores o modelo usa, e quais ele inventou.
 *
 * Marcador inventado é o erro que aparece na frente da cliente: `{{cliente.rg}}`
 * ficaria literalmente no papel que ela vai assinar. Conferir na hora de salvar
 * o modelo é a única chance de pegar antes disso.
 */
export function conferirModelo(corpoMd: string): ConferenciaDoModelo {
	const usados = new Set<Marcador>();
	const desconhecidos: MarcadorDesconhecido[] = [];

	for (const m of corpoMd.matchAll(PADRAO_DE_MARCADOR)) {
		const nome = m[1] as string;
		if ((MARCADORES as readonly string[]).includes(nome)) usados.add(nome as Marcador);
		else desconhecidos.push({ marcador: nome });
	}

	return { usados: [...usados], desconhecidos };
}

export type ResultadoDaRenderizacao =
	| { ok: true; corpo: string }
	| { ok: false; faltando: MarcadorSemValor[] };

/**
 * Preenche o modelo.
 *
 * **Recusa quando falta valor**, em vez de deixar o marcador no texto ou trocar
 * por vazio. Um termo de consentimento com `{{cliente.nome}}` impresso é um
 * documento sem valor jurídico; um com o nome em branco é pior, porque parece
 * pronto.
 */
export function renderizar(corpoMd: string, valores: ValoresDoDocumento): ResultadoDaRenderizacao {
	const { usados } = conferirModelo(corpoMd);
	const faltando: MarcadorSemValor[] = usados
		.filter((m) => {
			const v = valores[m];
			return v === undefined || v.trim() === "";
		})
		.map((marcador) => ({ marcador }));

	if (faltando.length > 0) return { ok: false, faltando };

	/**
	 * A substituição é feita **uma vez**, sobre o texto original. Substituir em
	 * cascata deixaria um valor que contém `{{...}}` virar marcador na rodada
	 * seguinte — e um nome de cliente não deveria conseguir injetar campo.
	 */
	const corpo = corpoMd.replace(PADRAO_DE_MARCADOR, (inteiro, nome: string) => {
		const v = valores[nome as Marcador];
		return v === undefined ? inteiro : v;
	});

	return { ok: true, corpo };
}

export type MotivoDeRecusaDeModelo = "sem_titulo" | "sem_corpo" | "marcador_desconhecido";

export interface RecusaDeModelo {
	motivo: MotivoDeRecusaDeModelo;
	mensagem: string;
}

export type ResultadoDoModelo =
	| { ok: true; modelo: Omit<ModeloDeDocumento, "id" | "versao"> }
	| { ok: false; recusas: RecusaDeModelo[] };

export function validarModelo(m: Omit<ModeloDeDocumento, "id" | "versao">): ResultadoDoModelo {
	const recusas: RecusaDeModelo[] = [];

	if (m.titulo.trim() === "") {
		recusas.push({ motivo: "sem_titulo", mensagem: "O documento precisa de um título." });
	}
	if (m.corpoMd.trim() === "") {
		recusas.push({ motivo: "sem_corpo", mensagem: "O documento está vazio." });
	}

	for (const d of conferirModelo(m.corpoMd).desconhecidos) {
		recusas.push({
			motivo: "marcador_desconhecido",
			mensagem: `O sistema não sabe preencher {{${d.marcador}}}. Ele sairia assim no papel.`,
		});
	}

	if (recusas.length > 0) return { ok: false, recusas };
	return { ok: true, modelo: { ...m, titulo: m.titulo.trim() } };
}

/**
 * Consentimento não promete resultado.
 *
 * A Resolução CFM 2.336/2023 proíbe, e um termo de consentimento é o pior
 * lugar possível para a promessa aparecer: é o documento em que a clínica
 * explica **riscos**. A checagem é um aviso, não uma recusa — o texto é
 * jurídico e quem escreve é quem responde por ele.
 */
const PROMESSAS = /\bgarant\w*|\bresultado garantido|100%|\bsem risco|\bcerteza de\b/i;

export function prometeResultado(corpoMd: string): boolean {
	return PROMESSAS.test(corpoMd);
}
