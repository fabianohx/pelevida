import type {
	DefinicaoDeCampo,
	DefinicaoNova,
	SimulacaoDeTroca,
	TipoDeCampoDaCliente,
	ValorDeCampo,
	ValorParaMigrar,
} from "@pelevia/core";
import { lerValorDeCampo, simularTrocaDeTipo } from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * Campos personalizados, contra o banco.
 *
 * Duas coisas que este arquivo carrega e que não dá para largar na tela:
 *
 * - **A permissão de ler dado clínico decide quais definições existem para quem
 *   pergunta.** Não é filtro de exibição, é filtro de consulta: campo marcado
 *   como clínico não sai do Postgres para uma sessão de recepção, então não há
 *   como ele acabar no HTML da grade nem no corpo de uma Server Action.
 * - **Trocar o tipo de um campo é migração de dado.** Simula, mostra o estrago,
 *   e só então grava — tudo numa transação. A alternativa que a primeira versão
 *   escolheu foi proibir a troca, o que é honesto e inútil: a clínica cadastra
 *   "Sessões" como texto no primeiro dia e descobre no segundo que queria
 *   número.
 */

interface LinhaDeDefinicao {
	id: string;
	label: string;
	type: string;
	options: string[] | null;
	required: boolean;
	clinical: boolean;
	agent_visible: boolean;
	position: number;
	archived_at: Date | null;
}

function daLinha(r: LinhaDeDefinicao): DefinicaoDeCampo {
	return {
		id: r.id,
		rotulo: r.label,
		tipo: r.type as TipoDeCampoDaCliente,
		opcoes: r.options ?? [],
		obrigatorio: r.required,
		clinico: r.clinical,
		visivelParaAgente: r.agent_visible,
		posicao: r.position,
		arquivadoEm: r.archived_at,
	};
}

export interface FiltroDeDefinicoes {
	/**
	 * Se a sessão tem `clinical.read`. **Sem padrão de propósito**: escrever o
	 * argumento em cada chamada é o que faz quem lê a chamada perceber que
	 * existe uma decisão de permissão ali.
	 */
	podeClinico: boolean;
	/** Arquivados entram só onde a clínica administra os campos e na ficha. */
	incluirArquivados?: boolean;
}

export async function lerDefinicoes(
	tx: TenantTx,
	f: FiltroDeDefinicoes,
): Promise<DefinicaoDeCampo[]> {
	const { rows } = await sql<LinhaDeDefinicao>`
		select id, label, type, options, required, clinical, agent_visible, position, archived_at
		from client_field_defs
		where ${f.incluirArquivados ? sql`true` : sql`archived_at is null`}
		  and ${f.podeClinico ? sql`true` : sql`clinical = false`}
		order by position, label
	`.execute(tx);
	return rows.map(daLinha);
}

/** Os rótulos dos campos **ativos**. É sobre eles que o nome é único. */
export async function rotulosEmUso(tx: TenantTx, exceto?: string): Promise<string[]> {
	const { rows } = await sql<{ label: string }>`
		select label from client_field_defs
		where archived_at is null and (${exceto ?? null}::uuid is null or id <> ${exceto ?? null}::uuid)
	`.execute(tx);
	return rows.map((r) => r.label);
}

export async function criarDefinicao(tx: TenantTx, d: DefinicaoNova): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into client_field_defs
			(label, type, options, required, clinical, agent_visible, position)
		values (
			${d.rotulo}, ${d.tipo},
			${d.tipo === "escolha" ? JSON.stringify(d.opcoes) : null}::jsonb,
			${d.obrigatorio}, ${d.clinico}, ${d.visivelParaAgente}, ${d.posicao}
		)
		returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

/**
 * Edita tudo menos o tipo.
 *
 * O tipo tem caminho próprio — `trocarTipo` — porque mexer nele mexe em todo
 * valor gravado. Deixá-lo aqui, entre o rótulo e a ordem, faria a operação mais
 * cara da tela parecer a mais barata.
 */
export async function editarDefinicao(
	tx: TenantTx,
	id: string,
	d: Pick<
		DefinicaoNova,
		"rotulo" | "opcoes" | "obrigatorio" | "clinico" | "visivelParaAgente" | "posicao"
	>,
	tipo: TipoDeCampoDaCliente,
): Promise<void> {
	await sql`
		update client_field_defs
		set label = ${d.rotulo},
		    options = ${tipo === "escolha" ? JSON.stringify(d.opcoes) : null}::jsonb,
		    required = ${d.obrigatorio},
		    clinical = ${d.clinico},
		    agent_visible = ${d.visivelParaAgente},
		    position = ${d.posicao}
		where id = ${id}
	`.execute(tx);

	/**
	 * Tirar uma opção da lista não apaga quem respondeu aquilo. A ficha continua
	 * mostrando, a grade continua filtrando, e a próxima gravação daquela ficha é
	 * que vai pedir uma opção válida. Apagar aqui seria uma perda de dado
	 * disparada por uma edição que a clínica considera cosmética.
	 */
}

/** Arquivar, nunca apagar: sem a definição, o valor gravado fica ilegível. */
export async function arquivarDefinicao(tx: TenantTx, id: string): Promise<void> {
	await sql`
		update client_field_defs set archived_at = now()
		where id = ${id} and archived_at is null
	`.execute(tx);
}

export async function reativarDefinicao(tx: TenantTx, id: string): Promise<void> {
	await sql`update client_field_defs set archived_at = null where id = ${id}`.execute(tx);
}

// ── valores ───────────────────────────────────────────────────────────

interface LinhaDeValor {
	field_id: string;
	type: string;
	value_text: string | null;
	value_number: string | null;
	value_date: string | null;
}

/**
 * Do banco para o domínio.
 *
 * `numeric` volta como **string** no driver do Postgres, e é o erro clássico:
 * sem o `Number()` aqui, `lerValorDeCampo` descartaria todo número e o campo
 * apareceria vazio na ficha de todo mundo.
 */
function valorDaLinha(r: LinhaDeValor): ValorDeCampo | undefined {
	const bruto =
		r.value_number !== null
			? Number(r.value_number)
			: r.value_date !== null
				? r.value_date
				: r.value_text;
	return lerValorDeCampo(r.type as TipoDeCampoDaCliente, bruto);
}

export async function lerValores(
	tx: TenantTx,
	clientId: string,
	definicoes: readonly DefinicaoDeCampo[],
): Promise<Record<string, ValorDeCampo>> {
	if (definicoes.length === 0) return {};

	const { rows } = await sql<LinhaDeValor>`
		select v.field_id, d.type, v.value_text, to_char(v.value_date, 'YYYY-MM-DD') as value_date,
		       v.value_number
		from client_field_values v
		join client_field_defs d on d.id = v.field_id
		where v.client_id = ${clientId}
		  and v.field_id = any(${sql.val(definicoes.map((d) => d.id))}::uuid[])
	`.execute(tx);

	const saida: Record<string, ValorDeCampo> = {};
	for (const r of rows) {
		const v = valorDaLinha(r);
		if (v !== undefined) saida[r.field_id] = v;
	}
	return saida;
}

/** Os valores de várias clientes de uma vez. Para a grade, que lê cinco mil. */
export async function lerValoresDeTodas(
	tx: TenantTx,
	definicoes: readonly DefinicaoDeCampo[],
): Promise<Map<string, Record<string, ValorDeCampo>>> {
	const porCliente = new Map<string, Record<string, ValorDeCampo>>();
	if (definicoes.length === 0) return porCliente;

	const { rows } = await sql<LinhaDeValor & { client_id: string }>`
		select v.client_id, v.field_id, d.type, v.value_text,
		       to_char(v.value_date, 'YYYY-MM-DD') as value_date, v.value_number
		from client_field_values v
		join client_field_defs d on d.id = v.field_id
		where v.field_id = any(${sql.val(definicoes.map((d) => d.id))}::uuid[])
	`.execute(tx);

	for (const r of rows) {
		const v = valorDaLinha(r);
		if (v === undefined) continue;
		const atual = porCliente.get(r.client_id) ?? {};
		atual[r.field_id] = v;
		porCliente.set(r.client_id, atual);
	}
	return porCliente;
}

/**
 * Grava os valores dos campos que **este autor** podia escrever.
 *
 * Só as linhas desses campos são tocadas; as outras sobrevivem intactas. É o
 * que impede a recepção de apagar os campos clínicos toda vez que salva a
 * ficha — e com uma tabela de valores isso deixa de ser cuidado de código e
 * vira consequência do `delete ... where field_id = any(...)`.
 */
export async function gravarValores(
	tx: TenantTx,
	clientId: string,
	editaveis: readonly DefinicaoDeCampo[],
	novos: Readonly<Record<string, ValorDeCampo>>,
): Promise<void> {
	const { rows } = await sql<{ existe: boolean }>`
		select exists (select 1 from clients where id = ${clientId}) as existe
	`.execute(tx);
	if (rows[0]?.existe !== true) throw new ClienteInexistenteError(clientId);

	/**
	 * Arquivado nunca entra na lista de tocáveis, nem para apagar. Ele não
	 * aparece no formulário, então chegaria sempre ausente — e ausente significa
	 * apagado. Sem esta linha, salvar qualquer ficha depois de arquivar um campo
	 * apagaria o valor que arquivar existe para preservar.
	 */
	const tocaveis = editaveis.filter((d) => !d.arquivadoEm);
	if (tocaveis.length === 0) return;

	const ids = tocaveis.map((d) => d.id);
	await sql`
		delete from client_field_values
		where client_id = ${clientId} and field_id = any(${sql.val(ids)}::uuid[])
	`.execute(tx);

	const porId = new Map(tocaveis.map((d) => [d.id, d]));
	for (const [fieldId, valor] of Object.entries(novos)) {
		const d = porId.get(fieldId);
		if (!d) continue;
		await gravarUm(tx, clientId, d.tipo, fieldId, valor);
	}
}

async function gravarUm(
	tx: TenantTx,
	clientId: string,
	tipo: TipoDeCampoDaCliente,
	fieldId: string,
	valor: ValorDeCampo,
): Promise<void> {
	const texto = tipo === "numero" || tipo === "data" ? null : String(valor);
	const numero = tipo === "numero" ? Number(valor) : null;
	const data = tipo === "data" ? String(valor) : null;

	await sql`
		insert into client_field_values (client_id, field_id, value_text, value_number, value_date)
		values (${clientId}, ${fieldId}, ${texto}, ${numero}, ${data}::date)
		on conflict (client_id, field_id) do update
		set value_text = excluded.value_text,
		    value_number = excluded.value_number,
		    value_date = excluded.value_date,
		    updated_at = now()
	`.execute(tx);
}

// ── troca de tipo ─────────────────────────────────────────────────────

/**
 * O que aconteceria se o tipo mudasse. Não escreve nada.
 *
 * A conversão é de `@pelevia/core` e é a **mesma** que a gravação usa. Duas
 * implementações divergiriam, e a divergência apareceria como uma simulação
 * prometendo converter algo que a gravação depois recusa — que é o pior jeito
 * de errar, porque a clínica já disse sim.
 */
export async function simularTroca(
	tx: TenantTx,
	fieldId: string,
	destino: { tipo: TipoDeCampoDaCliente; opcoes: readonly string[] },
): Promise<SimulacaoDeTroca> {
	const atual = await umaDefinicao(tx, fieldId);
	const valores = await valoresDoCampo(tx, fieldId, atual.tipo);
	return simularTrocaDeTipo(valores, destino, atual.tipo);
}

/**
 * Troca o tipo e migra os valores, numa transação.
 *
 * A ordem é: apaga tudo, troca o tipo, reinsere o que converteu. Parece
 * violento e é o único jeito correto — o gatilho confere cada linha contra o
 * tipo **atual** do campo, então uma linha antiga que sobrevivesse à troca
 * ficaria inconsistente sem nada acusar. Apagar tudo garante que não sobra
 * nenhuma.
 *
 * Devolve a simulação que foi de fato aplicada, para o registro ficar com o
 * número real e não com o que a tela previu antes.
 */
export async function trocarTipo(
	tx: TenantTx,
	fieldId: string,
	destino: { tipo: TipoDeCampoDaCliente; opcoes: readonly string[] },
): Promise<SimulacaoDeTroca> {
	/**
	 * A conta é a mesma da prévia, e é a **mesma chamada**. Recalcular aqui daria
	 * duas implementações da mesma pergunta, e a divergência apareceria como uma
	 * prévia prometendo converter algo que a gravação depois recusa — que é o
	 * pior jeito de errar, porque a clínica já disse sim.
	 */
	const s = await simularTroca(tx, fieldId, destino);

	await sql`delete from client_field_values where field_id = ${fieldId}`.execute(tx);

	await sql`
		update client_field_defs
		set type = ${destino.tipo},
		    options = ${destino.tipo === "escolha" ? JSON.stringify(destino.opcoes) : null}::jsonb
		where id = ${fieldId}
	`.execute(tx);

	for (const c of s.convertidos) {
		await gravarUm(tx, c.clientId, destino.tipo, fieldId, c.valor);
	}
	return s;
}

async function umaDefinicao(tx: TenantTx, id: string): Promise<DefinicaoDeCampo> {
	const { rows } = await sql<LinhaDeDefinicao>`
		select id, label, type, options, required, clinical, agent_visible, position, archived_at
		from client_field_defs where id = ${id}
	`.execute(tx);
	const r = rows[0];
	if (!r) throw new CampoInexistenteError(id);
	return daLinha(r);
}

/**
 * Os valores de um campo, com o nome de quem preencheu.
 *
 * O nome vem junto porque a lista de perdas é lida por uma pessoa decidindo se
 * corrige à mão antes de trocar, e um uuid não ajuda ninguém a decidir isso.
 */
async function valoresDoCampo(
	tx: TenantTx,
	fieldId: string,
	tipo: TipoDeCampoDaCliente,
): Promise<ValorParaMigrar[]> {
	const { rows } = await sql<{
		client_id: string;
		name: string;
		value_text: string | null;
		value_number: string | null;
		value_date: string | null;
	}>`
		select v.client_id, c.name, v.value_text, v.value_number,
		       to_char(v.value_date, 'YYYY-MM-DD') as value_date
		from client_field_values v
		join clients c on c.id = v.client_id
		where v.field_id = ${fieldId}
		order by c.name
	`.execute(tx);

	const saida: ValorParaMigrar[] = [];
	for (const r of rows) {
		const v = valorDaLinha({ field_id: fieldId, type: tipo, ...r });
		if (v !== undefined) saida.push({ clientId: r.client_id, nomeDaCliente: r.name, valor: v });
	}
	return saida;
}

export class ClienteInexistenteError extends Error {
	constructor(readonly clientId: string) {
		super(`Cliente ${clientId} não existe nesta clínica.`);
		this.name = "ClienteInexistenteError";
	}
}

export class CampoInexistenteError extends Error {
	constructor(readonly fieldId: string) {
		super(`Campo personalizado ${fieldId} não existe nesta clínica.`);
		this.name = "CampoInexistenteError";
	}
}
