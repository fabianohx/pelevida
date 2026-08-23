import {
	type AtendimentoImportado,
	chaveDoNome,
	type RelatorioDeConferencia,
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
