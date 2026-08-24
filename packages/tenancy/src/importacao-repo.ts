import {
	type AtendimentoImportado,
	type ContagemDoObjeto,
	chaveComIndice,
	chaveDoNome,
	type EscopoDaImportacao,
	indiceDeCodigos,
	type RelatorioDeConferencia,
	type ResultadoDaSincronizacao,
	resultadoZerado,
	type VendaImportada,
} from "@pelevia/core";
import { sql } from "kysely";
import type { TenantTx } from "./session";

/**
 * A escrita da importação do Belle.
 *
 * Mora aqui e não em `tools/import-belle` pela regra 1: nenhum acesso a banco
 * fora de `packages/tenancy`. A ferramenta lê planilha e monta o relatório; a
 * gravação é daqui, numa transação só.
 *
 * **Ou entra tudo, ou não entra nada.** Uma importação pela metade é o pior
 * estado possível: parece que deu certo, e o histórico está partido. Quando nem
 * isso basta, a recuperação é derrubar o schema e provisionar de novo — e é por
 * isso que esta função **recusa** rodar sobre uma clínica que já tem gente.
 */

export interface DadosImportados {
	atendimentos: readonly AtendimentoImportado[];
	vendas: readonly VendaImportada[];
	relatorio: RelatorioDeConferencia;
}

export class ClinicaNaoVaziaError extends Error {
	constructor() {
		super(
			"Já existem clientes nesta clínica. Importe num schema novo: " +
				"derrube este e provisione de novo.",
		);
		this.name = "ClinicaNaoVaziaError";
	}
}

export async function gravarImportacao(tx: TenantTx, d: DadosImportados): Promise<void> {
	/**
	 * Recusa importar por cima. Uma segunda rodada sobre dados existentes
	 * duplicaria o histórico, e histórico duplicado é indistinguível de
	 * cliente que voltou — o motor leria movimento onde não houve.
	 */
	const { rows } = await sql<{ n: string }>`select count(*) as n from clients`.execute(tx);
	if (Number(rows[0]?.n ?? 0) > 0) {
		throw new ClinicaNaoVaziaError();
	}

	const servicos = new Map<string, string>();
	for (const c of d.relatorio.classificacoes) {
		const { rows: r } = await sql<{ id: string }>`
			insert into services (name, duration_minutes, price_cents, privacy_class)
			values (${c.nome}, 60, 0, ${c.privacidade})
			returning id
		`.execute(tx);
		servicos.set(chaveDoNome(c.nome), r[0]?.id as string);
	}

	const profissionais = new Map<string, string>();
	for (const nome of new Set(d.atendimentos.map((a) => a.profissional).filter((p) => p !== ""))) {
		const { rows: r } = await sql<{ id: string }>`
			insert into professionals (name) values (${nome}) returning id
		`.execute(tx);
		profissionais.set(chaveDoNome(nome), r[0]?.id as string);
	}

	/**
	 * O telefone vem do atendimento mais recente, e o nome também: o Belle
	 * guarda a grafia do dia do cadastro, e a mais nova é a que a clínica
	 * reconhece.
	 */
	const clientes = new Map<string, string>();
	const ultimoDado = new Map<string, { nome: string; telefone: string | null; dia: string }>();

	for (const a of [...d.atendimentos].sort((x, y) => x.dia.localeCompare(y.dia))) {
		ultimoDado.set(a.chave, { nome: a.cliente, telefone: a.telefone, dia: a.dia });
	}
	for (const v of [...d.vendas].sort((x, y) => x.dia.localeCompare(y.dia))) {
		const atual = ultimoDado.get(v.chave);
		if (!atual || v.dia >= atual.dia) {
			ultimoDado.set(v.chave, {
				nome: v.cliente,
				telefone: atual?.telefone ?? null,
				dia: v.dia,
			});
		}
	}

	for (const [chave, d] of ultimoDado) {
		const { rows: r } = await sql<{ id: string }>`
			insert into clients (name, phone_e164) values (${d.nome}, ${d.telefone})
			returning id
		`.execute(tx);
		clientes.set(chave, r[0]?.id as string);
	}

	/** Só o que aconteceu vira atendimento. Desmarcado é falta, não visita. */
	for (const a of d.atendimentos) {
		if (a.status !== "Atendido") continue;

		const clientId = clientes.get(a.chave);
		const profId = profissionais.get(chaveDoNome(a.profissional));
		const servId = servicos.get(chaveDoNome(a.servico));
		if (!clientId || !profId || !servId) continue;

		await sql`
			insert into attendances (client_id, professional_id, service_id, performed_at)
			values (${clientId}, ${profId}, ${servId}, ${`${a.dia}T${a.hora ?? "12:00"}:00Z`})
		`.execute(tx);
	}

	for (const v of d.vendas) {
		const clientId = clientes.get(v.chave);
		if (!clientId) continue;

		/**
		 * A situação do Belle vira `status` do nosso lado, e é a coluna gerada
		 * `counts_as_revenue` que decide a receita. A régua é a mesma do resto
		 * do sistema — importar como `confirmed` uma venda cancelada seria
		 * inflar a receita de estreia da clínica.
		 */
		await sql`
			insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents, status)
			values (${clientId}, ${`${v.dia}T12:00:00Z`}, ${v.brutoCents}, ${v.descontoCents},
			        ${v.liquidoCents}, ${v.contaComoReceita ? "confirmed" : "cancelled"})
		`.execute(tx);
	}
}

// ── sincronização: criar ou atualizar ─────────────────────────────────

/**
 * A importação que pode rodar de novo.
 *
 * `gravarImportacao`, acima, recusa clínica com gente e não sabe atualizar.
 * Ela continua existindo porque é o caminho da migração inicial, onde recusar é
 * a proteção certa: a primeira carga tem que cair num schema limpo.
 *
 * Esta aqui é a de todo dia. A diferença inteira está em `on conflict (source,
 * external_id)`: a linha do Belle encontra a linha daqui pelo número que o
 * Belle usa, e atualiza em vez de nascer de novo.
 *
 * Numa transação só, como a outra. Uma importação pela metade é o pior estado
 * possível — parece que deu certo e o histórico está partido.
 */
export const ORIGEM_BELLE = "belle";

/**
 * O escopo é o do domínio, não uma cópia dele.
 *
 * Escrito à mão aqui, um objeto novo em `OBJETOS_IMPORTAVEIS` entrava no núcleo
 * e **não** chegava ao repositório — que continuaria compilando e ignorando o
 * objeto novo em silêncio. É a mesma armadilha do `Record<Uniao, T>` com união
 * desatualizada.
 */
export type EscopoDoRepo = EscopoDaImportacao;

export async function sincronizarImportacao(
	tx: TenantTx,
	d: DadosImportados,
	escopo: EscopoDoRepo,
): Promise<ResultadoDaSincronizacao> {
	const r = resultadoZerado();

	/**
	 * O índice é montado sobre os **dois** relatórios antes de qualquer chave ser
	 * calculada. Um relatório exportado de tela mais antiga vem sem o código
	 * grudado no nome, e sem emprestar o código do outro a mesma pessoa entraria
	 * duas vezes — uma pelo código, uma pelo nome.
	 */
	const codigos = indiceDeCodigos([...d.atendimentos, ...d.vendas]);

	const servicos = escopo.servicos
		? await sincronizarServicos(tx, d, r)
		: await mapaExistente(tx, "services");
	const profissionais = escopo.profissionais
		? await sincronizarProfissionais(tx, d, r)
		: await mapaExistente(tx, "professionals");
	const clientes = escopo.clientes
		? await sincronizarClientes(tx, d, r, codigos)
		: await mapaExistente(tx, "clients");

	if (escopo.atendimentos) {
		await sincronizarAtendimentos(tx, d, r, { clientes, profissionais, servicos, codigos });
	}
	if (escopo.vendas) await sincronizarVendas(tx, d, r, clientes, codigos);

	return r;
}

/**
 * O que já veio do Belle antes, por chave externa.
 *
 * Usado quando o objeto **não** está no escopo desta rodada mas é preciso para
 * apontar: trazer só vendas exige encontrar as clientes que vieram na semana
 * passada. Sem isso, "só vendas" descartaria tudo por falta de dono.
 */
async function mapaExistente(tx: TenantTx, tabela: string): Promise<Map<string, string>> {
	const { rows } = await sql<{ id: string; external_id: string }>`
		select id, external_id from ${sql.id(tabela)}
		where source = ${ORIGEM_BELLE} and external_id is not null
	`.execute(tx);
	return new Map(rows.map((x) => [x.external_id, x.id]));
}

/**
 * A classe de privacidade é recalculada a cada importação e sobrescreve. É
 * decisão de plataforma, não da clínica: um serviço que passou a citar termo
 * sensível tem que parar de ser citável na mesma hora.
 *
 * Duração e preço **não** entram no update. O Belle não exporta os dois, e
 * zerar o que a clínica ajustou aqui seria a importação apagando trabalho.
 */
const COLUNAS_DE_SERVICO: readonly ColunaDoLote[] = [
	{ nome: "name", tipo: "text", atualiza: true },
	{ nome: "duration_minutes", tipo: "integer", atualiza: false },
	{ nome: "price_cents", tipo: "bigint", atualiza: false },
	{ nome: "privacy_class", tipo: "text", atualiza: true },
];

async function sincronizarServicos(
	tx: TenantTx,
	d: DadosImportados,
	r: ResultadoDaSincronizacao,
): Promise<Map<string, string>> {
	const linhas = d.relatorio.classificacoes.map((c) => ({
		chave: chaveDoNome(c.nome),
		valores: [c.nome, 60, 0, c.privacidade],
	}));
	return indexar(await upsertEmLote(tx, "services", COLUNAS_DE_SERVICO, linhas), r.servicos);
}

const COLUNAS_DE_PROFISSIONAL: readonly ColunaDoLote[] = [
	{ nome: "name", tipo: "text", atualiza: true },
];

async function sincronizarProfissionais(
	tx: TenantTx,
	d: DadosImportados,
	r: ResultadoDaSincronizacao,
): Promise<Map<string, string>> {
	const nomes = [...new Set(d.atendimentos.map((a) => a.profissional).filter((p) => p !== ""))];
	const linhas = nomes.map((nome) => ({ chave: chaveDoNome(nome), valores: [nome] }));
	return indexar(
		await upsertEmLote(tx, "professionals", COLUNAS_DE_PROFISSIONAL, linhas),
		r.profissionais,
	);
}

async function sincronizarClientes(
	tx: TenantTx,
	d: DadosImportados,
	r: ResultadoDaSincronizacao,
	codigos: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
	/**
	 * Dois critérios diferentes na mesma passada, e a diferença importa.
	 *
	 * **O nome é o mais recente.** O Belle guarda a grafia do dia do cadastro, e
	 * a mais nova é a que a clínica reconhece.
	 *
	 * **Telefone e CPF são o mais recente que existe.** Não é a mesma coisa: uma
	 * linha nova sem CPF não sabe mais que uma linha velha com CPF — ela só não
	 * traz a coluna. Tratar os dois pela mesma régua apagava o CPF que veio numa
	 * venda de junho porque havia um atendimento de julho, e sem CPF a adoção de
	 * quem já estava aqui nunca acontecia.
	 */
	interface Acumulado {
		nome: string;
		diaDoNome: string;
		telefone: string | null;
		diaDoTelefone: string;
		cpf: string | null;
		diaDoCpf: string;
	}
	const ultimo = new Map<string, Acumulado>();

	const registrar = (
		chave: string,
		dados: { nome: string; telefone: string | null; cpf: string | null; dia: string },
	) => {
		const a = ultimo.get(chave);
		if (!a) {
			ultimo.set(chave, {
				nome: dados.nome,
				diaDoNome: dados.dia,
				telefone: dados.telefone,
				diaDoTelefone: dados.dia,
				cpf: dados.cpf,
				diaDoCpf: dados.dia,
			});
			return;
		}

		if (dados.dia >= a.diaDoNome) {
			a.nome = dados.nome;
			a.diaDoNome = dados.dia;
		}
		/** Só entra valor que existe, e só se for mais novo que o que já existe. */
		if (dados.telefone !== null && (a.telefone === null || dados.dia >= a.diaDoTelefone)) {
			a.telefone = dados.telefone;
			a.diaDoTelefone = dados.dia;
		}
		if (dados.cpf !== null && (a.cpf === null || dados.dia >= a.diaDoCpf)) {
			a.cpf = dados.cpf;
			a.diaDoCpf = dados.dia;
		}
	};

	for (const a of d.atendimentos) {
		registrar(chaveComIndice(a, codigos), {
			nome: a.cliente,
			telefone: a.telefone,
			cpf: null,
			dia: a.dia,
		});
	}
	for (const v of d.vendas) {
		registrar(chaveComIndice(v, codigos), {
			nome: v.cliente,
			telefone: null,
			cpf: v.cpf,
			dia: v.dia,
		});
	}

	/**
	 * Um CPF, uma ficha.
	 *
	 * `clients.cpf` é único aqui, e o Belle tem a mesma pessoa cadastrada duas
	 * vezes com códigos diferentes — é o caso comum num sistema de clínica com
	 * anos de uso, não o raro. Sem esta passada, a segunda ficha estoura a
	 * restrição e derruba a importação inteira.
	 *
	 * As duas entram: cada uma carrega uma parte do histórico, e descartar uma
	 * perderia atendimento. Só a primeira leva o documento, e o resto é contado
	 * para a clínica poder ir lá arrumar.
	 */
	const donoDoCpf = await donosDeCpf(
		tx,
		[...ultimo.values()].map((c) => c.cpf).filter((c): c is string => c !== null),
	);

	for (const [chave, c] of ultimo) {
		if (c.cpf === null) continue;
		const dono = donoDoCpf.get(c.cpf);
		if (dono === undefined) donoDoCpf.set(c.cpf, chave);
		else if (dono !== chave) {
			c.cpf = null;
			r.clientes.cpfRepetido += 1;
		}
	}

	/**
	 * A adoção acontece de uma vez, antes de qualquer insert.
	 *
	 * Antes era um `update` por cliente com CPF — mil e trezentas idas ao banco
	 * para reivindicar, na prática, um punhado de fichas. Um `update` só resolve
	 * a mesma coisa e devolve exatamente quem foi reivindicado.
	 */
	const mapa = await adotarClientes(
		tx,
		[...ultimo].flatMap(([chave, c]) => (c.cpf ? [{ chave, cpf: c.cpf }] : [])),
	);
	r.clientes.adotados += mapa.size;

	/** Quem não foi adotada entra pelo caminho normal. */
	const linhas = [...ultimo]
		.filter(([chave]) => !mapa.has(chave))
		.map(([chave, c]) => ({ chave, valores: [c.nome, c.telefone, c.cpf] }));

	indexar(await upsertEmLote(tx, "clients", COLUNAS_DE_CLIENTE, linhas), r.clientes, mapa);
	return mapa;
}

const COLUNAS_DE_CLIENTE: readonly ColunaDoLote[] = [
	{ nome: "name", tipo: "text", atualiza: true },
	/**
	 * `preserva` porque o Belle às vezes exporta a coluna vazia, e deixar o valor
	 * novo sozinho apagaria o que veio na importação passada.
	 */
	{ nome: "phone_e164", tipo: "text", atualiza: true, preserva: true },
	{ nome: "cpf", tipo: "text", atualiza: true, preserva: true },
];

/**
 * Quem já é dono de cada CPF **entre as linhas que vieram do Belle**.
 *
 * A restrição `source is not null` não é otimização: uma ficha cadastrada à mão
 * com aquele CPF é justamente o alvo da adoção, algumas linhas abaixo. Contá-la
 * como dona faz o CPF ser removido antes de a adoção acontecer, e aí a adoção
 * nunca acontece — a ficha da clínica fica órfã e uma nova nasce ao lado.
 *
 * Foi assim que o teste da adoção quebrou depois que a desduplicação entrou. As
 * duas regras são certas e a ordem entre elas é que decide.
 */
async function donosDeCpf(tx: TenantTx, cpfs: readonly string[]): Promise<Map<string, string>> {
	if (cpfs.length === 0) return new Map();

	const { rows } = await sql<{ cpf: string; external_id: string }>`
		select cpf, external_id from clients
		where cpf = any(${sql.val([...new Set(cpfs)])}::text[]) and source is not null
	`.execute(tx);

	return new Map(rows.map((x) => [x.cpf, x.external_id]));
}

/**
 * Adota, de uma vez, as clientes que já estavam aqui sem origem.
 *
 * Por CPF, que é único e não erra. Por nome **não**: duas Marias Silva numa
 * clínica de cinco mil pessoas é o caso comum, não o raro, e um casamento
 * errado funde duas fichas — inclusive o histórico clínico — sem jeito bom de
 * desfazer. Quem não tem CPF entra como cliente nova, e a clínica funde à mão
 * se quiser.
 *
 * O `returning` diz quem foi de fato reivindicada, que é o número que a tela
 * mostra em separado — é o único momento da importação em que encostamos numa
 * linha que não fomos nós que criamos.
 */
async function adotarClientes(
	tx: TenantTx,
	candidatas: ReadonlyArray<{ chave: string; cpf: string }>,
): Promise<Map<string, string>> {
	const mapa = new Map<string, string>();
	if (candidatas.length === 0) return mapa;

	const { rows } = await sql<{ id: string; external_id: string }>`
		update clients set source = ${ORIGEM_BELLE}, external_id = c.chave
		from unnest(
			${sql.val(candidatas.map((c) => c.chave))}::text[],
			${sql.val(candidatas.map((c) => c.cpf))}::text[]
		) as c(chave, cpf)
		where clients.cpf = c.cpf and clients.source is null
		returning clients.id, clients.external_id
	`.execute(tx);

	for (const x of rows) mapa.set(x.external_id, x.id);
	return mapa;
}

async function sincronizarAtendimentos(
	tx: TenantTx,
	d: DadosImportados,
	r: ResultadoDaSincronizacao,
	mapas: {
		clientes: Map<string, string>;
		profissionais: Map<string, string>;
		servicos: Map<string, string>;
		codigos: ReadonlyMap<string, string>;
	},
): Promise<void> {
	const linhas: Array<{ chave: string; valores: readonly unknown[] }> = [];

	for (const a of d.atendimentos) {
		/** Só o que aconteceu vira atendimento. Desmarcado é falta, não visita. */
		if (a.status !== "Atendido") continue;

		/**
		 * Sem o `ID` do Belle não dá para reencontrar a linha na próxima rodada, e
		 * inserir mesmo assim duplicaria o histórico toda vez. Fica de fora,
		 * contada — e a contagem é o que faz a clínica perceber que exportou o
		 * relatório antigo, sem a coluna.
		 */
		if (!a.id) {
			r.atendimentos.ignorados += 1;
			continue;
		}

		const clientId = mapas.clientes.get(chaveComIndice(a, mapas.codigos));
		const profId = mapas.profissionais.get(chaveDoNome(a.profissional));
		const servId = mapas.servicos.get(chaveDoNome(a.servico));
		if (!clientId || !profId || !servId) {
			r.atendimentos.ignorados += 1;
			continue;
		}

		linhas.push({
			chave: a.id,
			valores: [clientId, profId, servId, `${a.dia}T${a.hora ?? "12:00"}:00Z`],
		});
	}

	indexar(await upsertEmLote(tx, "attendances", COLUNAS_DE_ATENDIMENTO, linhas), r.atendimentos);
}

const COLUNAS_DE_ATENDIMENTO: readonly ColunaDoLote[] = [
	{ nome: "client_id", tipo: "uuid", atualiza: true },
	{ nome: "professional_id", tipo: "uuid", atualiza: true },
	{ nome: "service_id", tipo: "uuid", atualiza: true },
	{ nome: "performed_at", tipo: "timestamptz", atualiza: true },
];

async function sincronizarVendas(
	tx: TenantTx,
	d: DadosImportados,
	r: ResultadoDaSincronizacao,
	clientes: Map<string, string>,
	codigos: ReadonlyMap<string, string>,
): Promise<void> {
	const linhas: Array<{ chave: string; valores: readonly unknown[] }> = [];

	for (const v of d.vendas) {
		if (!v.id) {
			r.vendas.ignorados += 1;
			continue;
		}

		const clientId = clientes.get(chaveComIndice(v, codigos));
		if (!clientId) {
			r.vendas.ignorados += 1;
			continue;
		}

		/**
		 * A situação é reimportada e sobrescreve. É o ponto da reimportação
		 * existir: a venda que estava "Em Aberto" na semana passada e foi paga
		 * agora precisa virar receita aqui também, e é `counts_as_revenue` que
		 * decide isso a partir do status.
		 */
		linhas.push({
			chave: v.id,
			valores: [
				clientId,
				`${v.dia}T12:00:00Z`,
				v.brutoCents,
				v.descontoCents,
				v.liquidoCents,
				v.contaComoReceita ? "confirmed" : "cancelled",
			],
		});
	}

	indexar(await upsertEmLote(tx, "sales", COLUNAS_DE_VENDA, linhas), r.vendas);
}

const COLUNAS_DE_VENDA: readonly ColunaDoLote[] = [
	{ nome: "client_id", tipo: "uuid", atualiza: true },
	{ nome: "sold_at", tipo: "timestamptz", atualiza: true },
	{ nome: "gross_cents", tipo: "bigint", atualiza: true },
	{ nome: "discount_cents", tipo: "bigint", atualiza: true },
	{ nome: "net_cents", tipo: "bigint", atualiza: true },
	{ nome: "status", tipo: "text", atualiza: true },
];

/**
 * Passa o desfecho de um lote para o placar, e devolve o mapa de chave → id.
 *
 * O `mapa` opcional é para clientes, onde parte das linhas já foi resolvida pela
 * adoção e o resto vem do upsert — atendimento e venda não têm como saber por
 * qual caminho a cliente chegou, então os dois entram no mesmo mapa.
 */
function indexar(
	desfechos: Map<string, DesfechoDoUpsert>,
	contagem: ContagemDoObjeto,
	mapa: Map<string, string> = new Map(),
): Map<string, string> {
	for (const [chave, d] of desfechos) {
		mapa.set(chave, d.id);
		if (d.criado) contagem.criados += 1;
		else contagem.atualizados += 1;
	}
	return mapa;
}

/**
 * Um `insert ... on conflict` para **muitas** linhas de uma vez.
 *
 * A versão anterior fazia uma ida ao banco por linha. Numa clínica de verdade
 * isso é 423 serviços + 1.365 clientes + 8.115 atendimentos + 897 vendas ≈ doze
 * mil idas sequenciais, e o custo não é só tempo: a transação de escrita fica
 * aberta os trinta segundos inteiros, e sob PgBouncer em modo transação isso
 * segura uma conexão do pool esse tempo todo. Duas clínicas importando ao mesmo
 * tempo já arrisca o pool da frota.
 *
 * Em lote são ~20 idas no total. A semântica é a mesma de antes — mesmo
 * `on conflict`, mesmo `xmax = 0` para distinguir inserção de atualização.
 *
 * ## Por que `unnest` e não `values (...), (...)`
 *
 * `values` gera um placeholder por célula, e o Postgres para em 65.535
 * parâmetros por statement. Com `unnest` é **um array por coluna** — o número
 * de parâmetros é o número de colunas, não o de células, e o tamanho do lote
 * deixa de ser uma conta de risco.
 *
 * O `where external_id is not null` repetido no `on conflict` também não é
 * enfeite: o índice único é parcial, e o Postgres só o aceita como alvo de
 * inferência com a condição junto. Sem ela a mensagem é "no unique or exclusion
 * constraint matching", que não menciona índice parcial.
 */

/** Linhas por statement. Com `unnest`, o limite prático é memória, não parâmetro. */
const TAMANHO_DO_LOTE = 1000;

interface ColunaDoLote {
	nome: string;
	/** O tipo do array no `unnest`. Sem ele o Postgres não sabe o que recebeu. */
	tipo: string;
	/** Entra no `do update`? Chave e carimbo de origem não entram. */
	atualiza: boolean;
	/**
	 * `coalesce(novo, antigo)` em vez de sobrescrever.
	 *
	 * Para coluna que a origem às vezes exporta vazia: deixar o valor novo
	 * sozinho apagaria o que veio na importação passada.
	 */
	preserva?: boolean;
}

interface DesfechoDoUpsert {
	id: string;
	criado: boolean;
}

/**
 * Devolve, por chave externa, o id da linha e se ela nasceu agora.
 *
 * Casa o `returning` de volta pela `external_id` — a ordem de retorno de um
 * `insert` múltiplo não é garantida, e casar por posição seria um bug que só
 * aparece quando o Postgres resolve reordenar.
 */
async function upsertEmLote(
	tx: TenantTx,
	tabela: string,
	colunas: readonly ColunaDoLote[],
	linhas: ReadonlyArray<{ chave: string; valores: readonly unknown[] }>,
): Promise<Map<string, DesfechoDoUpsert>> {
	const saida = new Map<string, DesfechoDoUpsert>();
	if (linhas.length === 0) return saida;

	/**
	 * A mesma chave não pode aparecer duas vezes no mesmo lote.
	 *
	 * `ON CONFLICT DO UPDATE command cannot affect row a second time` — o
	 * Postgres recusa o statement inteiro, não a linha. E o dado real tem chave
	 * repetida: o Belle lista a mesma venda uma vez por item, então dois
	 * `ID Venda` iguais chegam aqui na mesma rodada.
	 *
	 * A versão linha-a-linha tolerava sem avisar, porque cada `insert` era um
	 * statement e o último simplesmente sobrescrevia o anterior. **Fica a mesma
	 * regra**: o último ganha. A diferença é que agora ela está escrita, e não é
	 * um efeito de ordem de execução.
	 */
	const porChave = new Map<string, { chave: string; valores: readonly unknown[] }>();
	for (const l of linhas) porChave.set(l.chave, l);
	const unicas = [...porChave.values()];

	const nomes = colunas.map((c) => c.nome);
	const atualizaveis = colunas.filter((c) => c.atualiza);

	const setDoUpdate = sql.join(
		atualizaveis.map((c) =>
			c.preserva
				? sql`${sql.id(c.nome)} = coalesce(excluded.${sql.id(c.nome)}, ${sql.id(tabela)}.${sql.id(c.nome)})`
				: sql`${sql.id(c.nome)} = excluded.${sql.id(c.nome)}`,
		),
		sql`, `,
	);

	for (let i = 0; i < unicas.length; i += TAMANHO_DO_LOTE) {
		const lote = unicas.slice(i, i + TAMANHO_DO_LOTE);

		/** Um array por coluna, mais o array de chaves. É o que `unnest` desdobra. */
		const arrays = colunas.map(
			(c, col) => sql`${sql.val(lote.map((l) => l.valores[col]))}::${sql.raw(c.tipo)}[]`,
		);
		const chaves = sql`${sql.val(lote.map((l) => l.chave))}::text[]`;

		const { rows } = await sql<{ id: string; external_id: string; criado: boolean }>`
			/*
			 * A ordem das colunas segue a ordem do unnest: as colunas de dado, depois
			 * a chave externa, e a origem por último — que é a única constante e por
			 * isso vem do select, não de um array.
			 */
			insert into ${sql.id(tabela)} (${sql.join(
				nomes.map((n) => sql.id(n)),
				sql`, `,
			)}, external_id, source)
			select *, ${ORIGEM_BELLE} from unnest(${sql.join([...arrays, chaves], sql`, `)})
			on conflict (source, external_id) where external_id is not null
			do update set ${setDoUpdate}
			returning id, external_id, (xmax = 0) as criado
		`.execute(tx);

		for (const r of rows) saida.set(r.external_id, { id: r.id, criado: r.criado });
	}
	return saida;
}

// ── histórico ─────────────────────────────────────────────────────────

export interface RodadaDeImportacao {
	id: string;
	escopo: Record<string, boolean>;
	desfecho: "running" | "ok" | "failed";
	contagens: ResultadoDaSincronizacao | Record<string, never>;
	detalhe: string | null;
	quando: Date;
}

/**
 * Registra o que foi trazido, na mesma transação da importação.
 *
 * Na mesma transação de propósito: um registro que sobrevive a uma importação
 * desfeita diria que a clínica tem 1.365 clientes que ela não tem. Guarda o
 * placar e o escopo, **nunca a planilha** — guardar o arquivo seria guardar a
 * base de clientes duplicada, num lugar que ninguém lembra de incluir num
 * pedido de exclusão de dados.
 */
export async function registrarImportacao(
	tx: TenantTx,
	d: {
		escopo: EscopoDoRepo;
		desfecho: "ok" | "failed";
		contagens: ResultadoDaSincronizacao | Record<string, never>;
		detalhe?: string | null;
	},
): Promise<void> {
	await sql`
		insert into import_runs (source, scope, outcome, counts, detail, finished_at)
		values (${ORIGEM_BELLE}, ${JSON.stringify(d.escopo)}::jsonb, ${d.desfecho},
		        ${JSON.stringify(d.contagens)}::jsonb, ${d.detalhe ?? null}, now())
	`.execute(tx);
}

/** A última rodada, para a tela dizer quando foi. */
export async function ultimaImportacao(tx: TenantTx): Promise<RodadaDeImportacao | null> {
	const { rows } = await sql<{
		id: string;
		scope: Record<string, boolean>;
		outcome: RodadaDeImportacao["desfecho"];
		counts: ResultadoDaSincronizacao;
		detail: string | null;
		started_at: Date;
	}>`
		select id, scope, outcome, counts, detail, started_at
		from import_runs order by started_at desc limit 1
	`.execute(tx);

	const r = rows[0];
	return r
		? {
				id: r.id,
				escopo: r.scope,
				desfecho: r.outcome,
				contagens: r.counts,
				detalhe: r.detail,
				quando: r.started_at,
			}
		: null;
}
