/**
 * Campos personalizados da cliente.
 *
 * A clínica define quais campos existem; este módulo diz o que é uma definição
 * válida, o que é um valor válido, e o que acontece com os valores gravados
 * quando o tipo de um campo muda. Nenhum banco, nenhum React — as duas pontas
 * precisam da mesma regra, e a tela é `"use client"`.
 *
 * ## Por que não é texto livre
 *
 * Um campo "Observações" resolveria em uma migração e destruiria a única coisa
 * que este produto tem de diferente: dado que dá para consultar. `tipo de pele`
 * com seis opções responde "quem é fototipo IV"; a mesma informação escrita à
 * mão responde nada. É também o que faz o campo servir para o agente decidir
 * alguma coisa em vez de só ocupar espaço no prompt.
 *
 * ## O campo não tem chave, tem identidade
 *
 * O valor é guardado em `client_field_values`, apontando para o `id` da
 * definição. Não existe chave textual, e por isso **renomear é livre** — a
 * versão anterior guardava num `jsonb` indexado pelo nome, e ali renomear
 * órfãva tudo.
 *
 * ## O que vai para o modelo
 *
 * Campo marcado `visivelParaAgente` vai; os outros não. Lista branca, decidida
 * campo a campo pela clínica. E `clinico` e `visivelParaAgente` são mutuamente
 * exclusivos, no banco e aqui: dado que a recepção não pode ler também não vai
 * para um modelo. A seleção e a limpeza do que efetivamente entra no prompt
 * moram em `engine/campos-no-prompt.ts`, junto do resto do filtro de
 * privacidade.
 */

export const TIPOS_DE_CAMPO = ["texto", "numero", "data", "escolha"] as const;
export type TipoDeCampo = (typeof TIPOS_DE_CAMPO)[number];

export function ehTipoDeCampo(v: unknown): v is TipoDeCampo {
	return typeof v === "string" && (TIPOS_DE_CAMPO as readonly string[]).includes(v);
}

/** O que um campo personalizado guarda. Sem objeto e sem aninhamento. */
export type ValorDeCampo = string | number;

export interface DefinicaoDeCampo {
	id: string;
	rotulo: string;
	tipo: TipoDeCampo;
	/** Em ordem, só para `escolha`. Vazio nos outros tipos. */
	opcoes: readonly string[];
	obrigatorio: boolean;
	/** Só quem tem `clinical.read` enxerga. Nunca vai ao modelo. */
	clinico: boolean;
	/** Os agentes podem ler ao escrever uma mensagem. Padrão falso. */
	visivelParaAgente: boolean;
	posicao: number;
	arquivadoEm: Date | null;
}

/** O que a clínica preenche. Sem `id`, sem `arquivadoEm`. */
export type DefinicaoNova = Omit<DefinicaoDeCampo, "id" | "arquivadoEm">;

export type MotivoDeRejeicao =
	| "faltando"
	| "tipo_errado"
	| "campo_desconhecido"
	| "opcao_invalida"
	| "campo_arquivado";

export interface Rejeicao {
	campo: string;
	rotulo: string;
	motivo: MotivoDeRejeicao;
}

export const MAX_CHARS_DO_ROTULO = 40;
export const MAX_CHARS_DO_TEXTO = 200;
export const MAX_OPCOES = 30;

export interface DefinicaoValidada {
	ok: true;
	valor: DefinicaoNova;
}
export interface DefinicaoRejeitada {
	ok: false;
	erros: Record<string, string>;
}

/**
 * Valida uma definição.
 *
 * `rotulosEmUso` são os dos campos **ativos**, e só eles: arquivar e recriar
 * com o mesmo nome é legítimo, porque os valores antigos ficam presos ao campo
 * antigo pelo `id`. Ao editar, quem chama exclui o próprio rótulo da lista.
 */
export function validarDefinicao(
	entrada: {
		rotulo: unknown;
		tipo: unknown;
		opcoes?: unknown;
		obrigatorio?: unknown;
		clinico?: unknown;
		visivelParaAgente?: unknown;
		posicao?: unknown;
	},
	rotulosEmUso: readonly string[] = [],
): DefinicaoValidada | DefinicaoRejeitada {
	const erros: Record<string, string> = {};

	const rotulo = String(entrada.rotulo ?? "").trim();
	if (rotulo === "") erros.rotulo = "Dê um nome ao campo.";
	else if (rotulo.length > MAX_CHARS_DO_ROTULO) {
		erros.rotulo = `No máximo ${MAX_CHARS_DO_ROTULO} caracteres.`;
	} else if (rotulosEmUso.some((r) => mesmoRotulo(r, rotulo))) {
		erros.rotulo = "Já existe um campo em uso com esse nome.";
	}

	if (!ehTipoDeCampo(entrada.tipo)) erros.tipo = "Escolha o tipo do campo.";

	const opcoes = normalizarOpcoes(entrada.opcoes);
	if (entrada.tipo === "escolha") {
		if (opcoes.length === 0) erros.opcoes = "Liste as opções, uma por linha.";
		else if (opcoes.length > MAX_OPCOES) erros.opcoes = `No máximo ${MAX_OPCOES} opções.`;
		else if (new Set(opcoes).size !== opcoes.length) erros.opcoes = "Há opções repetidas.";
	}

	const clinico = entrada.clinico === true;
	const visivelParaAgente = entrada.visivelParaAgente === true;
	/**
	 * O banco também recusa. Aqui é para a clínica ler uma frase em vez de uma
	 * violação de restrição — e para o par nunca chegar ao banco.
	 */
	if (clinico && visivelParaAgente) {
		erros.clinico = "Informação clínica nunca vai para os agentes. Escolha uma das duas.";
	}

	if (Object.keys(erros).length > 0) return { ok: false, erros };

	return {
		ok: true,
		valor: {
			rotulo,
			tipo: entrada.tipo as TipoDeCampo,
			opcoes: entrada.tipo === "escolha" ? opcoes : [],
			obrigatorio: entrada.obrigatorio === true,
			clinico,
			visivelParaAgente,
			posicao: Number.isFinite(Number(entrada.posicao)) ? Number(entrada.posicao) : 0,
		},
	};
}

/** Nomes iguais a menos de acento, caixa e espaço nas pontas. */
export function mesmoRotulo(a: string, b: string): boolean {
	const n = (s: string) => s.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
	return n(a) === n(b);
}

/** Uma por linha, sem vazias e sem espaço nas pontas. */
export function normalizarOpcoes(bruto: unknown): string[] {
	const itens = Array.isArray(bruto) ? bruto : String(bruto ?? "").split("\n");
	return itens.map((i) => String(i).trim()).filter((i) => i !== "");
}

export interface ValoresValidados {
	ok: true;
	/** Por `id` de campo. Campo vazio **some** em vez de virar `""`. */
	valores: Record<string, ValorDeCampo>;
}
export interface ValoresRejeitados {
	ok: false;
	rejeicoes: Rejeicao[];
}

/**
 * Valida os valores de uma cliente contra as definições que quem escreve pode
 * escrever.
 *
 * `definicoes` é a lista **editável por este autor**, não a lista inteira: a
 * recepção não recebe as definições clínicas, então também não pode ser cobrada
 * por elas nem apagá-las sem querer.
 *
 * Campo arquivado é rejeitado em vez de ignorado. Ignorar faria o formulário
 * parecer ter salvo algo que não salvou — e o valor antigo continua visível na
 * ficha, o que torna a mentira convincente.
 */
export function validarValores(
	definicoes: readonly DefinicaoDeCampo[],
	entrada: Record<string, unknown>,
): ValoresValidados | ValoresRejeitados {
	const rejeicoes: Rejeicao[] = [];
	const valores: Record<string, ValorDeCampo> = {};
	const porId = new Map(definicoes.map((d) => [d.id, d]));

	for (const id of Object.keys(entrada)) {
		const d = porId.get(id);
		if (!d) rejeicoes.push({ campo: id, rotulo: id, motivo: "campo_desconhecido" });
		else if (d.arquivadoEm) {
			rejeicoes.push({ campo: id, rotulo: d.rotulo, motivo: "campo_arquivado" });
		}
	}

	for (const d of definicoes) {
		if (d.arquivadoEm) continue;

		const bruto = entrada[d.id];
		const vazio = bruto === undefined || bruto === null || String(bruto).trim() === "";

		if (vazio) {
			if (d.obrigatorio) {
				rejeicoes.push({ campo: d.id, rotulo: d.rotulo, motivo: "faltando" });
			}
			continue;
		}

		const valor = converterValor(d.tipo, bruto, d.opcoes);
		if (valor === undefined) {
			const motivo: MotivoDeRejeicao = d.tipo === "escolha" ? "opcao_invalida" : "tipo_errado";
			rejeicoes.push({ campo: d.id, rotulo: d.rotulo, motivo });
			continue;
		}
		valores[d.id] = valor;
	}

	return rejeicoes.length > 0 ? { ok: false, rejeicoes } : { ok: true, valores };
}

/**
 * O que uma entrada qualquer vira, no tipo pedido. `undefined` é "não vira".
 *
 * Exportada porque tem dois usuários e eles precisam concordar: a validação de
 * formulário e a **troca de tipo de um campo**, que é a mesma pergunta feita
 * sobre um valor que já está no banco. Duas implementações divergiriam, e a
 * divergência apareceria como uma simulação prometendo converter algo que a
 * gravação depois recusa.
 */
export function converterValor(
	tipo: TipoDeCampo,
	bruto: unknown,
	opcoes: readonly string[] = [],
): ValorDeCampo | undefined {
	switch (tipo) {
		case "texto": {
			const s = String(bruto).trim();
			return s.length >= 1 && s.length <= MAX_CHARS_DO_TEXTO ? s : undefined;
		}

		case "numero": {
			/**
			 * `Number("")` é 0 — mas o vazio já foi tratado antes. O que sobra tem
			 * que ser número de verdade, senão "três" viraria `NaN` e um `NaN` em
			 * `numeric` estoura no banco em vez de virar rejeição legível.
			 */
			const n = typeof bruto === "number" ? bruto : Number(String(bruto).trim().replace(",", "."));
			return Number.isFinite(n) ? n : undefined;
		}

		case "data": {
			const s = String(bruto).trim();
			return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined;
		}

		case "escolha": {
			const s = String(bruto).trim();
			return opcoes.includes(s) ? s : undefined;
		}
	}
}

/**
 * O que veio do banco, limpo contra a definição de hoje.
 *
 * Mais tolerante que `converterValor`, e não é descuido: a escrita recusa uma
 * escolha fora da lista, o que é certo. Ao ler, a mesma regra apagaria da tela
 * o valor de toda cliente que respondeu uma opção que a clínica removeu
 * depois — dado que está no banco, sumindo da ficha, sem aviso.
 */
export function lerValor(tipo: TipoDeCampo, bruto: unknown): ValorDeCampo | undefined {
	switch (tipo) {
		case "numero":
			return typeof bruto === "number" && Number.isFinite(bruto) ? bruto : undefined;
		case "data":
			return typeof bruto === "string" && /^\d{4}-\d{2}-\d{2}$/.test(bruto) ? bruto : undefined;
		default:
			return typeof bruto === "string" && bruto !== "" ? bruto : undefined;
	}
}

/** Como o valor aparece na tela. Data vira `dd/mm/aaaa`; ausente vira travessão. */
export function textoDoValor(
	d: Pick<DefinicaoDeCampo, "tipo">,
	valor: ValorDeCampo | undefined,
): string {
	if (valor === undefined) return "—";
	if (d.tipo === "data") {
		const [ano, mes, dia] = String(valor).split("-");
		/** Data de formato estranho sai como veio, não como `undefined/undefined`. */
		return ano && mes && dia ? `${dia}/${mes}/${ano}` : String(valor);
	}
	return String(valor);
}

// ── troca de tipo ─────────────────────────────────────────────────────

/**
 * Trocar o tipo de um campo é uma migração de dado, e é tratada como uma.
 *
 * "Texto" para "Número" converte "3" e não converte "três". A versão anterior
 * resolvia isso proibindo a troca, o que é honesto e inútil: a clínica cadastra
 * "Sessões" como texto no primeiro dia e descobre no segundo que queria número.
 *
 * O caminho é simular, mostrar o estrago, e só então gravar. O que **não** pode
 * acontecer é a troca converter em silêncio e a clínica descobrir semanas
 * depois que doze fichas ficaram em branco.
 */

export interface ValorParaMigrar {
	clientId: string;
	/** Para a clínica reconhecer de quem é a ficha na lista de perdas. */
	nomeDaCliente: string;
	valor: ValorDeCampo;
}

export interface PerdaNaTroca {
	clientId: string;
	nomeDaCliente: string;
	/** Como está hoje, para a clínica decidir se corrige à mão antes. */
	valorAtual: string;
}

export interface SimulacaoDeTroca {
	total: number;
	/** Os que sobrevivem, já convertidos. */
	convertidos: Array<{ clientId: string; valor: ValorDeCampo }>;
	/** Os que somem se a troca for adiante. */
	perdas: PerdaNaTroca[];
}

export function simularTrocaDeTipo(
	valores: readonly ValorParaMigrar[],
	destino: { tipo: TipoDeCampo; opcoes: readonly string[] },
	origem: TipoDeCampo,
): SimulacaoDeTroca {
	const convertidos: SimulacaoDeTroca["convertidos"] = [];
	const perdas: PerdaNaTroca[] = [];

	for (const v of valores) {
		const convertido = converterValor(destino.tipo, v.valor, destino.opcoes);
		if (convertido === undefined) {
			perdas.push({
				clientId: v.clientId,
				nomeDaCliente: v.nomeDaCliente,
				valorAtual: textoDoValor({ tipo: origem }, v.valor),
			});
		} else {
			convertidos.push({ clientId: v.clientId, valor: convertido });
		}
	}

	return { total: valores.length, convertidos, perdas };
}

/**
 * A troca precisa de confirmação?
 *
 * Só quando alguma ficha perde valor. Trocar o tipo de um campo que ninguém
 * preencheu, ou cuja conversão é total, não tem o que confirmar — e um diálogo
 * que sempre aparece é um diálogo que ninguém lê.
 */
export function trocaPrecisaDeConfirmacao(s: SimulacaoDeTroca): boolean {
	return s.perdas.length > 0;
}
