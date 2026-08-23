import { instanteLocal } from "@pelevia/core";
import { closeControlDb, controlDb, sqlTag as sql, withTenant } from "@pelevia/tenancy";

/**
 * Semeia um dia de agenda parecido com o do mockup, para conferir a tela.
 *
 * Dado de desenvolvimento. Nomes inventados e **nenhuma promessa de resultado**
 * em lugar nenhum — a regra do CFM vale para dado de exemplo também.
 */

const DIA = process.env.SEED_DIA ?? new Date().toISOString().slice(0, 10);

async function main(): Promise<void> {
	const control = controlDb();
	const t = await control
		.selectFrom("tenants")
		.select("id")
		.orderBy("created_at")
		.executeTakeFirstOrThrow();

	await withTenant(t.id, async (tx) => {
		await sql`delete from attendances`.execute(tx);
		await sql`delete from appointments`.execute(tx);
		await sql`delete from waitlist_entries`.execute(tx);
		await sql`delete from external_blocks`.execute(tx);

		const prof = async (nome: string) => {
			const { rows } = await sql<{ id: string }>`
				insert into professionals (name) values (${nome})
				on conflict do nothing returning id
			`.execute(tx);
			if (rows[0]) return rows[0].id;
			const r = await sql<{ id: string }>`
				select id from professionals where name = ${nome}
			`.execute(tx);
			return r.rows[0]?.id as string;
		};
		const lud = await prof("Ludmilla");
		const tai = await prof("Tainá");

		const servico = async (nome: string, exibicao: string, min: number, preco: number) => {
			const { rows } = await sql<{ id: string }>`
				insert into services (name, display_name, duration_minutes, price_cents)
				values (${nome}, ${exibicao}, ${min}, ${preco}) returning id
			`.execute(tx);
			return rows[0]?.id as string;
		};

		const cliente = async (nome: string) => {
			const { rows } = await sql<{ id: string }>`
				insert into clients (name, consent_contact) values (${nome}, true) returning id
			`.execute(tx);
			return rows[0]?.id as string;
		};

		const limpeza = await servico("LIMPEZA DE PELE", "Limpeza de pele", 60, 18000);
		const toxina = await servico("TOXINA BOTULINICA (APLIC)", "Toxina botulínica", 60, 120000);
		const skin = await servico("SKINBOOSTER", "Skinbooster", 60, 90000);
		const micro = await servico("MICROAGULHAMENTO", "Microagulhamento", 60, 45000);
		const radio = await servico("RADIOFREQUENCIA", "Radiofrequência", 60, 25000);
		const preench = await servico("PREENCHIMENTO LABIAL", "Preenchimento labial", 60, 150000);
		const avalia = await servico("AVALIACAO", "Avaliação", 30, 0);
		const drena = await servico("DRENAGEM LINFATICA", "Drenagem", 60, 20000);
		const peel = await servico("PEELING", "Peeling", 60, 35000);

		const marcar = async (
			nome: string,
			h: string,
			fim: string,
			servicoId: string,
			profId: string,
			status: string,
		) => {
			const c = await cliente(nome);
			await sql`
				insert into appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
				values (${c}, ${profId}, ${servicoId}, ${instanteLocal(DIA, h)}, ${instanteLocal(DIA, fim)},
				        ${status}::appointment_status)
			`.execute(tx);
			return c;
		};

		await marcar("Adriana Vaz", "08:00", "09:00", limpeza, tai, "attended");
		await marcar("Patrícia Lemes", "09:00", "10:00", toxina, lud, "attended");
		await marcar("Fernanda Ribas", "10:30", "11:30", skin, lud, "attended");
		await marcar("Sônia Del Rey", "11:30", "12:30", micro, tai, "no_show");
		await marcar("Sônia Barreto", "14:00", "15:00", radio, tai, "cancelled");
		await marcar("Renata Alcântara", "15:00", "16:00", radio, tai, "confirmed");
		await marcar("Juliana Ferraz", "16:00", "17:00", preench, lud, "confirmed");
		await marcar("Larissa Antunes", "17:00", "17:30", avalia, lud, "scheduled");
		await marcar("Vanessa Coelho", "18:00", "19:00", drena, tai, "scheduled");
		await marcar("Marina Peixoto", "19:00", "20:00", peel, tai, "scheduled");

		for (const nome of ["Cláudia Bastos", "Elaine Moretti", "Rita Camargo"]) {
			const c = await cliente(nome);
			await sql`
				insert into waitlist_entries (client_id, service_id, professional_id)
				values (${c}, ${radio}, ${tai})
			`.execute(tx);
		}

		const { rows } = await sql<{ id: string }>`
			insert into calendar_links (professional_id, external_calendar_id, credentials)
			values (${lud}, 'ludmilla@clinica.com.br', '{}'::jsonb)
			on conflict do nothing returning id
		`.execute(tx);
		if (rows[0]) {
			await sql`
				insert into external_blocks
					(calendar_link_id, professional_id, external_event_id, starts_at, ends_at, title)
				values (${rows[0].id}, ${lud}, 'evt-almoco',
				        ${instanteLocal(DIA, "12:30")}, ${instanteLocal(DIA, "13:30")}, 'Almoço')
			`.execute(tx);
		}
	});

	console.log(`agenda semeada em ${DIA}`);
}

try {
	await main();
} finally {
	await closeControlDb();
}
