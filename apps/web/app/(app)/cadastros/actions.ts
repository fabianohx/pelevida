"use server";

import { comClinica } from "@pelevia/app-kit";
import {
	can,
	ehTipoDeCampoDaCliente,
	normalizarOpcoes,
	PRIVACY_CLASSES,
	type SimulacaoDeTroca,
	serviceSchema,
	trocaPrecisaDeConfirmacao,
	validarCliente,
	validarDefinicao,
} from "@pelevia/core";
import {
	arquivarDefinicao,
	criarDefinicao,
	editarDefinicao,
	lerDefinicoes,
	reativarDefinicao,
	rotulosEmUso,
	simularTroca,
	trocarTipo,
} from "@pelevia/tenancy";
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

export interface EstadoDaTroca {
	/** O que aconteceria. Nada foi escrito ainda. */
	previa?: SimulacaoDeTroca;
	/** O que de fato aconteceu. */
	aplicada?: SimulacaoDeTroca;
	erro?: string;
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

/**
 * Cria ou edita um campo personalizado.
 *
 * Duas travas que não estão no validador de domínio porque dependem de quem
 * está pedindo:
 *
 * - **Marcar um campo como clínico exige poder ler prontuário.** Sem isso a
 *   recepção poderia desmarcar "alergias" e passar a ver o campo. Ela nem
 *   alcança a definição — `lerDefinicoes` filtra na consulta — mas a segunda
 *   trava custa uma linha e cobre o caminho de um `id` colado à mão.
 * - **O tipo não vem daqui.** Trocar o tipo mexe em todo valor gravado e tem
 *   caminho próprio, com prévia e confirmação. Aceitar o tipo neste formulário
 *   faria a operação mais cara da tela parecer a mais barata.
 */
export async function salvarCampo(_e: EstadoForm, form: FormData): Promise<EstadoForm> {
	const id = String(form.get("id") ?? "");

	try {
		await comClinica("registry.write", async (tx, ctx) => {
			const podeClinico = can(ctx.role, "clinical.read");
			const existente = id
				? (await lerDefinicoes(tx, { podeClinico, incluirArquivados: true })).find(
						(d) => d.id === id,
					)
				: undefined;
			if (id && !existente) throw new CampoNaoEncontrado();

			const r = validarDefinicao(
				{
					rotulo: form.get("rotulo"),
					/** Na edição o tipo é o gravado: trocar tem tela própria. */
					tipo: existente ? existente.tipo : form.get("tipo"),
					opcoes: form.get("opcoes"),
					obrigatorio: form.get("obrigatorio") === "on",
					clinico: podeClinico && form.get("clinico") === "on",
					visivelParaAgente: form.get("visivelParaAgente") === "on",
					posicao: form.get("posicao"),
				},
				await rotulosEmUso(tx, existente?.id),
			);
			if (!r.ok) throw new CampoRejeitado(r.erros);

			if (existente) await editarDefinicao(tx, existente.id, r.valor, existente.tipo);
			else await criarDefinicao(tx, r.valor);
		});
	} catch (e) {
		if (e instanceof CampoRejeitado) return { erros: e.erros };
		if (e instanceof CampoNaoEncontrado) {
			return { erros: { form: "Este campo não existe mais." } };
		}
		throw e;
	}

	revalidatePath("/cadastros/campos");
	revalidatePath("/clientes");
	return { ok: true };
}

/**
 * Troca o tipo de um campo, migrando os valores.
 *
 * Dois estágios no mesmo formulário: sem `confirmado`, devolve a prévia e não
 * escreve nada; com `confirmado`, executa. A prévia é recalculada na execução —
 * o número que vai para a tela de sucesso é o que de fato aconteceu, e não o
 * que foi previsto antes de alguém salvar uma ficha no meio.
 */
export async function trocarTipoDoCampo(_e: EstadoDaTroca, form: FormData): Promise<EstadoDaTroca> {
	const id = String(form.get("id") ?? "");
	const tipo = String(form.get("tipo") ?? "");
	const opcoes = normalizarOpcoes(form.get("opcoes"));
	const confirmado = form.get("confirmado") === "on";

	if (!ehTipoDeCampoDaCliente(tipo)) return { erro: "Escolha o tipo do campo." };
	if (tipo === "escolha" && opcoes.length === 0) {
		return { erro: "Liste as opções do novo tipo, uma por linha." };
	}

	try {
		const r = await comClinica("registry.write", async (tx, ctx) => {
			const defs = await lerDefinicoes(tx, {
				podeClinico: can(ctx.role, "clinical.read"),
				incluirArquivados: true,
			});
			const atual = defs.find((d) => d.id === id);
			if (!atual) throw new CampoNaoEncontrado();
			if (atual.tipo === tipo && tipo !== "escolha") throw new CampoRejeitado({ form: "" });

			const s = await simularTroca(tx, id, { tipo, opcoes });
			/**
			 * Sem perda, troca direto: um diálogo que sempre aparece é um diálogo
			 * que ninguém lê, e aí a confirmação para de significar alguma coisa.
			 */
			if (!confirmado && trocaPrecisaDeConfirmacao(s)) return { previa: s };
			return { aplicada: await trocarTipo(tx, id, { tipo, opcoes }) };
		});

		if ("previa" in r) return { previa: r.previa };

		revalidatePath("/cadastros/campos");
		revalidatePath("/clientes");
		return { ok: true, aplicada: r.aplicada };
	} catch (e) {
		if (e instanceof CampoNaoEncontrado) return { erro: "Este campo não existe mais." };
		if (e instanceof CampoRejeitado) return { erro: "O campo já é desse tipo." };
		throw e;
	}
}

/**
 * Arquiva, e é o mais perto de apagar que existe.
 *
 * Apagar a definição deixaria os valores no `jsonb` sem ninguém que soubesse
 * lê-los: `{"tipo_de_pele":"III"}` sem a definição é um dado que a clínica
 * preencheu em duzentas fichas e não aparece em lugar nenhum.
 */
export async function arquivarCampo(form: FormData): Promise<void> {
	const id = String(form.get("id") ?? "");
	await comClinica("registry.write", async (tx, ctx) => {
		const podeClinico = can(ctx.role, "clinical.read");
		const defs = await lerDefinicoes(tx, { podeClinico, incluirArquivados: true });
		if (defs.some((d) => d.id === id)) await arquivarDefinicao(tx, id);
	});
	revalidatePath("/cadastros/campos");
	revalidatePath("/clientes");
}

export async function reativarCampo(form: FormData): Promise<void> {
	const id = String(form.get("id") ?? "");
	await comClinica("registry.write", async (tx, ctx) => {
		const podeClinico = can(ctx.role, "clinical.read");
		const defs = await lerDefinicoes(tx, { podeClinico, incluirArquivados: true });
		if (defs.some((d) => d.id === id)) await reativarDefinicao(tx, id);
	});
	revalidatePath("/cadastros/campos");
	revalidatePath("/clientes");
}

/**
 * Rejeição de validação como exceção, e não como retorno.
 *
 * `comClinica` abre a transação e devolve o que a função devolver; sair pelo
 * retorno faria a transação **commitar** com metade do trabalho feito. Saindo
 * pela exceção, o Postgres desfaz.
 */
class CampoRejeitado extends Error {
	constructor(readonly erros: Record<string, string>) {
		super("campo rejeitado");
	}
}
class CampoNaoEncontrado extends Error {}
