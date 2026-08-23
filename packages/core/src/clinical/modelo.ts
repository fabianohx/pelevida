import type { CorpoClinico, ValorDeCorpo } from "./hash";

/**
 * O corpo do prontuário é estruturado, não um campo de texto livre.
 *
 * Texto livre é confortável de escrever e inútil depois: ninguém consegue
 * responder "quais clientes receberam o lote X" lendo trezentas anotações. Os
 * campos que existem aqui existem porque alguém precisa deles num dia ruim —
 * lote e validade são o que uma investigação de evento adverso persegue, e é
 * também o que a ANVISA cobra em rastreabilidade.
 *
 * A categoria do serviço é texto livre, escolhido pela clínica. O modelo é
 * escolhido a partir dela, e categoria desconhecida cai no modelo geral em vez
 * de recusar o registro — recusar o registro é como se perde a anotação.
 */

export type TipoDeCampo = "texto" | "numero" | "data" | "lista";

export interface Campo {
	nome: string;
	rotulo: string;
	tipo: TipoDeCampo;
	obrigatorio: boolean;
	/** Só para `numero`: o que a quantidade significa. */
	unidade?: string;
}

export type Modelo = "injetavel" | "energia" | "peeling" | "geral";

export const MODELOS: Record<Modelo, readonly Campo[]> = {
	/**
	 * Toxina e preenchedor. Lote e validade são obrigatórios e não é
	 * burocracia: sem eles um evento adverso não tem como ser rastreado até o
	 * frasco, e a clínica descobre isso no pior dia possível.
	 */
	injetavel: [
		{ nome: "produto", rotulo: "Produto", tipo: "texto", obrigatorio: true },
		{ nome: "lote", rotulo: "Lote", tipo: "texto", obrigatorio: true },
		{ nome: "validade", rotulo: "Validade", tipo: "data", obrigatorio: true },
		{ nome: "quantidade", rotulo: "Quantidade", tipo: "numero", obrigatorio: true, unidade: "U" },
		{ nome: "pontos", rotulo: "Pontos de aplicação", tipo: "lista", obrigatorio: false },
		{ nome: "intercorrencias", rotulo: "Intercorrências", tipo: "texto", obrigatorio: false },
		{ nome: "observacao", rotulo: "Observação", tipo: "texto", obrigatorio: false },
	],
	energia: [
		{ nome: "equipamento", rotulo: "Equipamento", tipo: "texto", obrigatorio: true },
		{ nome: "parametros", rotulo: "Parâmetros", tipo: "texto", obrigatorio: true },
		{ nome: "disparos", rotulo: "Disparos", tipo: "numero", obrigatorio: false },
		{ nome: "area", rotulo: "Área tratada", tipo: "texto", obrigatorio: true },
		{ nome: "intercorrencias", rotulo: "Intercorrências", tipo: "texto", obrigatorio: false },
		{ nome: "observacao", rotulo: "Observação", tipo: "texto", obrigatorio: false },
	],
	peeling: [
		{ nome: "agente", rotulo: "Agente", tipo: "texto", obrigatorio: true },
		{
			nome: "concentracao",
			rotulo: "Concentração",
			tipo: "numero",
			obrigatorio: true,
			unidade: "%",
		},
		{
			nome: "tempo",
			rotulo: "Tempo de permanência",
			tipo: "numero",
			obrigatorio: true,
			unidade: "min",
		},
		{ nome: "area", rotulo: "Área tratada", tipo: "texto", obrigatorio: true },
		{ nome: "intercorrencias", rotulo: "Intercorrências", tipo: "texto", obrigatorio: false },
		{ nome: "observacao", rotulo: "Observação", tipo: "texto", obrigatorio: false },
	],
	geral: [
		{ nome: "descricao", rotulo: "Descrição", tipo: "texto", obrigatorio: true },
		{ nome: "intercorrencias", rotulo: "Intercorrências", tipo: "texto", obrigatorio: false },
		{ nome: "observacao", rotulo: "Observação", tipo: "texto", obrigatorio: false },
	],
};

const POR_PALAVRA: ReadonlyArray<readonly [RegExp, Modelo]> = [
	[/toxina|botox|botulin|preench|filler|bioestimul|skinboost|enzim/i, "injetavel"],
	[/laser|luz|ipl|radiofrequ|ultrassom|ultraform|criofrequ|microagulh|led/i, "energia"],
	[/peeling|ácido|acido|despigment/i, "peeling"],
];

/**
 * Do texto que a clínica digitou para o modelo.
 *
 * Casa por palavra e não por igualdade porque a categoria real vem escrita de
 * dez jeitos — "Toxina Botulínica", "toxina", "botox full face".
 */
export function modeloParaCategoria(categoria: string | null): Modelo {
	if (!categoria) return "geral";
	for (const [padrao, modelo] of POR_PALAVRA) if (padrao.test(categoria)) return modelo;
	return "geral";
}

export type MotivoDeRejeicao = "faltando" | "tipo_errado" | "campo_desconhecido";

export interface Rejeicao {
	campo: string;
	rotulo: string;
	motivo: MotivoDeRejeicao;
}

export interface CorpoValidado {
	ok: true;
	corpo: CorpoClinico;
}
export interface CorpoRejeitado {
	ok: false;
	rejeicoes: Rejeicao[];
}

/**
 * Valida e **normaliza**: campo vazio some em vez de virar `""`.
 *
 * String vazia e ausência são a mesma coisa para quem lê o prontuário e coisas
 * diferentes para o hash. Deixar as duas formas conviverem é garantir que dois
 * registros idênticos tenham hashes diferentes.
 */
export function validarCorpo(
	modelo: Modelo,
	entrada: Record<string, unknown>,
): CorpoValidado | CorpoRejeitado {
	const campos = MODELOS[modelo];
	const rejeicoes: Rejeicao[] = [];
	const corpo: CorpoClinico = {};

	for (const chave of Object.keys(entrada)) {
		if (!campos.some((c) => c.nome === chave)) {
			rejeicoes.push({ campo: chave, rotulo: chave, motivo: "campo_desconhecido" });
		}
	}

	for (const campo of campos) {
		const bruto = entrada[campo.nome];
		const vazio = bruto === undefined || bruto === null || bruto === "";

		if (vazio) {
			if (campo.obrigatorio) {
				rejeicoes.push({ campo: campo.nome, rotulo: campo.rotulo, motivo: "faltando" });
			}
			continue;
		}

		const valor = converter(campo, bruto);
		if (valor === undefined) {
			rejeicoes.push({ campo: campo.nome, rotulo: campo.rotulo, motivo: "tipo_errado" });
			continue;
		}
		corpo[campo.nome] = valor;
	}

	return rejeicoes.length > 0 ? { ok: false, rejeicoes } : { ok: true, corpo };
}

/** `undefined` quer dizer "não dá para converter". */
function converter(campo: Campo, bruto: unknown): ValorDeCorpo | undefined {
	switch (campo.tipo) {
		case "texto":
			return typeof bruto === "string" ? bruto.trim() : undefined;

		case "numero": {
			/**
			 * `Number("")` é 0, e um zero silencioso num campo de dose é o pior
			 * tipo de erro clínico: parece preenchido. O vazio já foi tratado
			 * antes; aqui o que sobra tem que ser número de verdade.
			 */
			const n = typeof bruto === "number" ? bruto : Number(String(bruto).replace(",", "."));
			return Number.isFinite(n) ? n : undefined;
		}

		case "data": {
			const s = String(bruto);
			return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined;
		}

		case "lista": {
			const itens = Array.isArray(bruto) ? bruto : String(bruto).split(",");
			const limpos = itens.map((i) => String(i).trim()).filter((i) => i.length > 0);
			return limpos.length > 0 ? limpos : undefined;
		}
	}
}
