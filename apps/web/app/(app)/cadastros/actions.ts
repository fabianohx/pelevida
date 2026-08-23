"use server";

import { comClinica } from "@pelevia/app-kit";
import { PRIVACY_CLASSES, serviceSchema, validarCliente } from "@pelevia/core";
import { revalidatePath } from "next/cache";

/**
 * As escritas de cadastro. Toda uma passa por `comClinica`, que confere o papel
 * e abre a transação com o `search_path` da clínica certa — não existe caminho
 * daqui até o banco que não passe por lá.
 */

export interface EstadoForm {
	erros?: Record<string, string>;
	ok?: boolean;
}

export async function salvarCliente(_e: EstadoForm, form: FormData): Promise<EstadoForm> {
	const r = validarCliente({
		name: form.get("name"),
		phone: form.get("phone"),
		cpf: form.get("cpf"),
		birthDate: form.get("birthDate"),
		consentContact: form.get("consentContact") === "on",
	});
	if (!r.ok) return { erros: r.erros };

	const c = r.valor;
	try {
		await comClinica("registry.write", async (tx) => {
			await tx
				.insertInto("clients")
				.values({
					name: c.name,
					phone_e164: c.phone,
					cpf: c.cpf,
					birth_date: c.birthDate,
					consent_contact: c.consentContact,
					consent_at: c.consentContact ? new Date() : null,
				})
				.execute();
		});
	} catch (e) {
		// `clients.cpf` é único: o banco é quem descobre a duplicata, porque
		// checar antes e inserir depois tem uma corrida entre as duas coisas.
		if (String(e).includes("clients_cpf_key")) {
			return { erros: { cpf: "Já existe uma cliente com este CPF." } };
		}
		throw e;
	}

	revalidatePath("/cadastros/clientes");
	return { ok: true };
}

export async function salvarServico(_e: EstadoForm, form: FormData): Promise<EstadoForm> {
	const r = serviceSchema.safeParse({
		name: form.get("name"),
		displayName: form.get("displayName"),
		durationMinutes: form.get("durationMinutes"),
		priceCents: Math.round(Number(String(form.get("price") ?? "0").replace(",", ".")) * 100),
		category: form.get("category"),
		returnIntervalDays: form.get("returnIntervalDays") || null,
		intervalSource: form.get("intervalSource") || "clinic",
		privacyClass: form.get("privacyClass") || "public",
		active: form.get("active") !== "off",
	});

	if (!r.success) {
		const erros: Record<string, string> = {};
		for (const i of r.error.issues) erros[String(i.path[0] ?? "form")] ??= i.message;
		return { erros };
	}

	const s = r.data;
	await comClinica("registry.write", async (tx) => {
		await tx
			.insertInto("services")
			.values({
				name: s.name,
				display_name: s.displayName,
				duration_minutes: s.durationMinutes,
				price_cents: s.priceCents,
				category: s.category,
				return_interval_days: s.returnIntervalDays,
				interval_source: s.intervalSource,
				privacy_class: s.privacyClass,
				active: s.active,
			})
			.execute();
	});

	revalidatePath("/cadastros/servicos");
	return { ok: true };
}

/**
 * Troca a classe de privacidade de um serviço.
 *
 * Ação separada, e não um campo escondido num formulário grande: é a decisão
 * que impede um tratamento de virar assunto de mensagem no WhatsApp, e tem que
 * ser um clique óbvio na lista.
 */
export async function alternarPrivacidade(form: FormData): Promise<void> {
	const id = String(form.get("id") ?? "");
	const atual = String(form.get("privacyClass") ?? "public");
	const nova =
		PRIVACY_CLASSES.includes(atual as never) && atual === "public" ? "sensitive" : "public";

	await comClinica("registry.write", async (tx) => {
		await tx.updateTable("services").set({ privacy_class: nova }).where("id", "=", id).execute();
	});

	revalidatePath("/cadastros/servicos");
}
