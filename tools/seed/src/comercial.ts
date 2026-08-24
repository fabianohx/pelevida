import {
	closeControlDb,
	controlDb,
	sqlTag as sql,
	type TenantTx,
	withTenant,
} from "@pelevia/tenancy";

/**
 * O lado do dinheiro, para conferir Caixa, Estoque, Relatórios e Radar.
 *
 * Sem isto, quatro telas do app abrem no estado vazio e não dá para saber se o
 * vazio é o desenho certo ou uma consulta quebrada — foi assim que o Radar
 * ficou meses parecendo pronto.
 *
 * Dado de desenvolvimento. Nomes inventados, e **nenhuma promessa de
 * resultado** em lugar nenhum: a regra do CFM vale para dado de exemplo
 * também. Roda depois de `db:seed:agenda`, que é quem cria as clientes.
 */

const HOJE = process.env.SEED_DIA ?? new Date().toISOString().slice(0, 10);

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

// ── as peças, cada uma legível sozinha ────────────────────────────────

async function limpar(tx: TenantTx): Promise<void> {
	// Ordem de dependência: filho antes do pai.
	await sql`delete from stock_movements`.execute(tx);
	await sql`delete from stock_lots`.execute(tx);
	await sql`delete from products`.execute(tx);
	await sql`delete from messages`.execute(tx);
	await sql`delete from opportunities`.execute(tx);
	await sql`delete from sale_items`.execute(tx);
	await sql`delete from sales`.execute(tx);
	await sql`delete from memberships`.execute(tx);
	await sql`delete from plans`.execute(tx);
	/** `cascade` na chave estrangeira leva `client_field_values` junto. */
	await sql`delete from client_field_defs`.execute(tx);
}

async function cliente(tx: TenantTx, nome: string): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		select id from clients where name = ${nome} limit 1
	`.execute(tx);
	const achado = rows[0]?.id;
	if (!achado) throw new Error(`Cliente "${nome}" não existe. Rode db:seed:agenda antes.`);
	return achado;
}

interface ServicoDoSeed {
	id: string;
	exibicao: string;
	preco: number;
}

async function servico(tx: TenantTx, nome: string): Promise<ServicoDoSeed> {
	const { rows } = await sql<{ id: string; exibicao: string; price_cents: string }>`
		select id, coalesce(display_name, name) as exibicao, price_cents
		from services where name = ${nome} limit 1
	`.execute(tx);
	const s = rows[0];
	if (!s) throw new Error(`Serviço "${nome}" não existe. Rode db:seed:agenda antes.`);
	return { id: s.id, exibicao: s.exibicao, preco: Number(s.price_cents) };
}

async function produto(tx: TenantTx, nome: string, preco: number, minimo: number): Promise<string> {
	const { rows } = await sql<{ id: string }>`
		insert into products (name, price_cents, track_lots, minimum_qty)
		values (${nome}, ${preco}, true, ${minimo}) returning id
	`.execute(tx);
	return rows[0]?.id as string;
}

async function lote(
	tx: TenantTx,
	produtoId: string,
	codigo: string,
	vence: string | null,
	qtd: number,
): Promise<void> {
	const { rows } = await sql<{ id: string }>`
		insert into stock_lots (product_id, lot_code, expires_on, unit_cost_cents)
		values (${produtoId}, ${codigo}, ${vence}::date, 42000) returning id
	`.execute(tx);
	if (qtd > 0) {
		await sql`
			insert into stock_movements (lot_id, kind, qty, note)
			values (${rows[0]?.id}, 'purchase', ${qtd}, 'Entrada de desenvolvimento')
		`.execute(tx);
	}
}

async function assinar(
	tx: TenantTx,
	planoId: string,
	nome: string,
	desde: number,
	cancelada: string | null,
): Promise<void> {
	const c = await cliente(tx, nome);
	await sql`
		insert into memberships
			(client_id, plan_id, monthly_cents, credit_cents, status, started_at, expires_on,
			 cancelled_at)
		values (${c}, ${planoId}, 29900, 35000,
		        ${cancelada ? "cancelled" : "active"},
		        ${somarDias(HOJE, desde)}::date, ${somarDias(HOJE, desde + 365)}::date,
		        ${cancelada}::date)
	`.execute(tx);
}

async function vender(
	tx: TenantTx,
	nome: string,
	quandoDias: number,
	itens: Array<{ servico: string; qtd?: number }>,
	status: "confirmed" | "cancelled" = "confirmed",
	motivo: string | null = null,
): Promise<void> {
	const c = await cliente(tx, nome);
	const resolvidos = await Promise.all(
		itens.map(async (i) => ({ ...(await servico(tx, i.servico)), qtd: i.qtd ?? 1 })),
	);
	const bruto = resolvidos.reduce((s, i) => s + i.preco * i.qtd, 0);

	const { rows } = await sql<{ id: string }>`
		insert into sales (client_id, sold_at, gross_cents, discount_cents, net_cents,
		                   status, cancelled_at, cancel_reason)
		values (${c}, ${`${somarDias(HOJE, quandoDias)}T14:00:00Z`}::timestamptz,
		        ${bruto}, 0, ${bruto}, ${status},
		        ${status === "cancelled" ? `${somarDias(HOJE, quandoDias)}T18:00:00Z` : null}::timestamptz,
		        ${motivo})
		returning id
	`.execute(tx);
	const venda = rows[0]?.id as string;

	for (const i of resolvidos) {
		// A descrição é o que o relatório agrupa. "Serviço" para todos faz
		// "Vendas por serviço" virar uma linha só com 100%.
		await sql`
			insert into sale_items (sale_id, kind, service_id, description, quantity,
			                        unit_cents, discount_cents, net_cents)
			values (${venda}, 'service', ${i.id}, ${i.exibicao}, ${i.qtd}, ${i.preco}, 0,
			        ${i.preco * i.qtd})
		`.execute(tx);
	}
}

async function oportunidade(
	tx: TenantTx,
	o: {
		nome: string;
		especie: string;
		valor: number;
		probabilidade: number;
		motivo: string;
		evidencia: Record<string, string>;
		corpo: string;
	},
): Promise<void> {
	const c = await cliente(tx, o.nome);
	const { rows } = await sql<{ id: string }>`
		insert into opportunities
			(client_id, kind, detected_on, expected_value_cents, return_probability,
			 score_cents, evidence, route, route_reason, status, expires_on)
		values (${c}, ${o.especie}::opportunity_kind, ${HOJE}::date, ${o.valor}, ${o.probabilidade},
		        ${Math.round(o.valor * o.probabilidade)}, ${JSON.stringify(o.evidencia)}::jsonb,
		        'radar', ${o.motivo}, 'open', ${somarDias(HOJE, 14)}::date)
		returning id
	`.execute(tx);
	await sql`
		insert into messages (id, client_id, opportunity_id, channel, body, guardrail_verdict,
		                      queued_at, created_at)
		values (gen_random_uuid(), ${c}, ${rows[0]?.id}, 'whatsapp', ${o.corpo},
		        '{"veredicto":"allow","motivos":[]}'::jsonb, now(), now())
	`.execute(tx);
}

// ── o roteiro ─────────────────────────────────────────────────────────

/**
 * Campos personalizados, preenchidos em algumas clientes e não em todas.
 *
 * Preencher tudo esconderia o que mais importa ver na tela: a célula vazia e a
 * faceta "em branco". Uma grade de exemplo com todas as células preenchidas não
 * distingue o desenho certo de uma consulta quebrada — que é a lição de sempre
 * deste seed.
 *
 * Os quatro cobrem as combinações que a tela precisa mostrar: liberado para o
 * agente, não liberado, e clínico — que nunca vai ao modelo e nem aparece para
 * a recepção.
 */
async function camposPersonalizados(tx: TenantTx): Promise<void> {
	const { rows } = await sql<{ id: string; label: string }>`
		insert into client_field_defs
			(label, type, options, required, clinical, agent_visible, position)
		values
			('Tipo de pele', 'escolha', '["I","II","III","IV","V","VI"]'::jsonb, false, false, true, 0),
			('Como conheceu', 'escolha',
			 '["Indicação","Instagram","Passou na frente","Google"]'::jsonb, false, false, true, 1),
			('Quem indicou', 'texto', null, false, false, false, 2),
			('Alergias', 'texto', null, false, true, false, 3)
		returning id, label
	`.execute(tx);

	const porRotulo = new Map(rows.map((r) => [r.label, r.id]));

	const preenchidas: Array<[string, Record<string, string>]> = [
		[
			"Rita Camargo",
			{ "Tipo de pele": "III", "Como conheceu": "Indicação", "Quem indicou": "Marina" },
		],
		["Marina Peixoto", { "Tipo de pele": "II", "Como conheceu": "Instagram" }],
		[
			"Cláudia Bastos",
			{ "Tipo de pele": "IV", "Como conheceu": "Indicação", Alergias: "Dipirona" },
		],
		["Renata Alcântara", { "Tipo de pele": "III", "Como conheceu": "Google" }],
		["Juliana Ferraz", { "Como conheceu": "Instagram" }],
		["Adriana Vaz", { "Tipo de pele": "II", "Como conheceu": "Passou na frente" }],
	];

	for (const [nome, valores] of preenchidas) {
		const clientId = await cliente(tx, nome);
		for (const [rotulo, valor] of Object.entries(valores)) {
			await sql`
				insert into client_field_values (client_id, field_id, value_text)
				values (${clientId}, ${porRotulo.get(rotulo)}, ${valor})
			`.execute(tx);
		}
	}
}

async function semear(tx: TenantTx): Promise<void> {
	await limpar(tx);
	await camposPersonalizados(tx);

	// Estoque: um de cada atenção, para a tela ter os quatro grupos.
	const toxinaP = await produto(tx, "Toxina botulínica 100U", 190000, 2);
	const acidoP = await produto(tx, "Ácido hialurônico 1ml", 120000, 3);
	const agulhaP = await produto(tx, "Agulha 30G", 200, 50);

	await lote(tx, toxinaP, "TX-2699", somarDias(HOJE, 210), 6);
	await lote(tx, toxinaP, "TX-2610", somarDias(HOJE, -12), 2); // vencido
	await lote(tx, acidoP, "AH-8801", somarDias(HOJE, 18), 5); // vence em breve
	await lote(tx, agulhaP, "AG-0044", null, 30); // abaixo do mínimo
	await lote(tx, agulhaP, "AG-0031", null, 0); // acabou

	const { rows: pl } = await sql<{ id: string }>`
		insert into plans (name, monthly_cents, credit_cents, validity_months)
		values ('Plano Pele', 29900, 35000, 12) returning id
	`.execute(tx);
	const plano = pl[0]?.id as string;

	await assinar(tx, plano, "Renata Alcântara", -200, null);
	await assinar(tx, plano, "Juliana Ferraz", -120, null);
	// Cancelada neste mês: é a causa que a narrativa do fechamento identifica.
	await assinar(tx, plano, "Fernanda Ribas", -400, somarDias(HOJE, -6));

	// Vendas: dois meses, para o relatório ter comparação.
	await vender(tx, "Adriana Vaz", 0, [{ servico: "LIMPEZA DE PELE" }]);
	await vender(tx, "Patrícia Lemes", 0, [{ servico: "TOXINA BOTULINICA (APLIC)" }]);
	await vender(tx, "Fernanda Ribas", 0, [{ servico: "SKINBOOSTER" }]);
	await vender(tx, "Renata Alcântara", -3, [{ servico: "RADIOFREQUENCIA", qtd: 2 }]);
	await vender(tx, "Juliana Ferraz", -8, [{ servico: "PREENCHIMENTO LABIAL" }]);
	await vender(tx, "Vanessa Coelho", -14, [{ servico: "DRENAGEM LINFATICA", qtd: 4 }]);
	await vender(tx, "Larissa Antunes", -20, [{ servico: "PEELING" }]);
	await vender(tx, "Cláudia Bastos", -35, [{ servico: "TOXINA BOTULINICA (APLIC)" }]);
	await vender(tx, "Elaine Moretti", -40, [{ servico: "SKINBOOSTER" }]);
	await vender(tx, "Rita Camargo", -45, [{ servico: "MICROAGULHAMENTO", qtd: 3 }]);
	await vender(tx, "Marina Peixoto", -52, [{ servico: "LIMPEZA DE PELE" }]);
	await vender(
		tx,
		"Sônia Del Rey",
		-5,
		[{ servico: "MICROAGULHAMENTO" }],
		"cancelled",
		"Cliente desistiu antes da primeira sessão",
	);

	// Radar: o que espera decisão. Os quatro motivos de rota são diferentes de
	// propósito — é a tarja do card que a tela precisa mostrar.
	await oportunidade(tx, {
		nome: "Rita Camargo",
		especie: "return_due",
		valor: 45000,
		probabilidade: 0.62,
		motivo: "Valor acima do teto do piloto automático",
		evidencia: {
			"última visita": "há 45 dias",
			"intervalo dela": "30 dias",
			"ciclo do serviço": "30 dias",
		},
		corpo:
			"Oi, Rita! Faz um tempinho desde o seu último microagulhamento. " +
			"Quer que eu veja um horário para esta semana?",
	});
	await oportunidade(tx, {
		nome: "Marina Peixoto",
		especie: "lapsed",
		valor: 18000,
		probabilidade: 0.31,
		motivo: "Probabilidade abaixo do piso do piloto automático",
		evidencia: {
			"última visita": "há 52 dias",
			"intervalo dela": "21 dias",
			"visitas no total": "3",
		},
		corpo: "Oi, Marina! Tudo bem? Faz um tempo que a gente não se vê por aqui.",
	});
	await oportunidade(tx, {
		nome: "Cláudia Bastos",
		especie: "plan_expiring",
		valor: 29900,
		probabilidade: 0.55,
		motivo: "Plano e mensalidade nunca saem no automático",
		evidencia: { "plano vence em": "18 dias", "crédito não usado": "R$ 350,00" },
		corpo: "Oi, Cláudia! Seu Plano Pele vence daqui a 18 dias e ainda tem crédito para usar.",
	});
	await oportunidade(tx, {
		nome: "Sônia Del Rey",
		especie: "post_procedure",
		valor: 0,
		probabilidade: 0.4,
		motivo: "Resultado clínico nunca sai no automático",
		evidencia: { "faltou em": HOJE, serviço: "Microagulhamento" },
		corpo: "Oi, Sônia! Vi que não deu para vir hoje. Quer que eu procure outro horário?",
	});
}

async function main(): Promise<void> {
	const control = controlDb();
	const t = await control
		.selectFrom("tenants")
		.select("id")
		.orderBy("created_at")
		.executeTakeFirstOrThrow();

	await withTenant(t.id, semear);

	console.log(
		`comercial semeado em ${HOJE}: estoque, planos, 12 vendas, 4 oportunidades, 4 campos`,
	);
}

try {
	await main();
} finally {
	await closeControlDb();
}
