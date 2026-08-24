import type { DiaCivil } from "./comportamental";

/**
 * Os detectores da varredura noturna.
 *
 * Cada um responde uma pergunta que as outras réguas não respondem, e cada um
 * produz uma **oportunidade** — nunca uma mensagem. Quem escreve é a
 * composição; quem decide se sai é o guarda-corpo. A separação existe para que
 * um detector novo não consiga, por construção, mandar nada.
 *
 * A regra que atravessa todos: **quem não vem há mais de noventa dias é
 * reativação, nunca sinal de risco.** Dizer "senti sua falta esta semana" para
 * quem sumiu em abril é a mensagem que ensina a bloquear a clínica.
 */

export type EspecieDeOportunidade =
	| "return_due"
	| "lapsed"
	| "first_visit_risk"
	| "idle_credit"
	| "plan_expiring"
	| "birthday"
	| "post_procedure"
	| "schedule_gap";

/**
 * O nome de cada espécie, em português de clínica.
 *
 * Fica no domínio e não na tela porque três telas mostram a mesma espécie — o
 * card do Radar, a grade e o relatório — e três traduções dariam três nomes
 * para a mesma coisa. A pessoa da recepção descobriria que "retorno de ciclo" e
 * "hora de voltar" são o mesmo, do jeito difícil.
 */
export const ROTULO_DA_ESPECIE: Record<EspecieDeOportunidade, string> = {
	return_due: "retorno de ciclo",
	lapsed: "esfriando",
	first_visit_risk: "primeira visita sem retorno",
	idle_credit: "crédito parado",
	plan_expiring: "plano vencendo",
	birthday: "aniversário",
	post_procedure: "pós-procedimento",
	schedule_gap: "buraco na agenda",
};

export interface Oportunidade {
	especie: EspecieDeOportunidade;
	clientId: string;
	/** Em centavos. Zero quando a oportunidade não tem valor direto. */
	valorCents: number;
	/** A conta, em português. Todo número mostra de onde saiu. */
	explicacao: string;
	/** Quando ela deixa de fazer sentido. Nulo = não expira. */
	validaAte: DiaCivil | null;
}

export function diasEntre(de: DiaCivil, ate: DiaCivil): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / dia);
}

function somarDias(dia: DiaCivil, n: number): DiaCivil {
	const d = new Date(`${dia}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

function emReais(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// ── sumida ────────────────────────────────────────────────────────────

/**
 * A partir de quantos dias sem vir a cliente é "sumida".
 *
 * Noventa é o mesmo corte do modelo comportamental, e tem que ser o mesmo: se
 * fossem dois números, existiria uma faixa em que a cliente não é nem risco nem
 * reativação, e ninguém falaria com ela.
 */
export const DIAS_PARA_SUMIR = 90;

/** Depois de um ano, é lista fria: outra conversa, outra régua, outro tom. */
export const DIAS_ATE_ESFRIAR = 365;

export interface ClienteParaVarredura {
	clientId: string;
	/** Nulo se nunca veio. */
	ultimaVisita: DiaCivil | null;
	primeiraVisita: DiaCivil | null;
	visitas: number;
	valor12mCents: number;
	aniversario: DiaCivil | null;
	/** Saldo de crédito de mensalidade, em centavos. */
	creditoCents: number;
	/** Sessões de pacote não usadas. */
	sessoesParadas: number;
	/** Quando a mensalidade vence. Nulo se não tem. */
	planoVenceEm: DiaCivil | null;
	/** Já tem horário marcado no futuro. */
	temAgendamentoFuturo: boolean;
}

export function sumidas(clientes: readonly ClienteParaVarredura[], hoje: DiaCivil): Oportunidade[] {
	return clientes
		.filter((c) => {
			if (c.ultimaVisita === null) return false;
			const dias = diasEntre(c.ultimaVisita, hoje);
			return dias > DIAS_PARA_SUMIR && dias <= DIAS_ATE_ESFRIAR;
		})
		.map((c) => {
			const dias = diasEntre(c.ultimaVisita as DiaCivil, hoje);
			return {
				especie: "lapsed" as const,
				clientId: c.clientId,
				valorCents: c.valor12mCents,
				explicacao: `Não vem há ${dias} dias. Gastou ${emReais(c.valor12mCents)} no último ano.`,
				validaAte: somarDias(c.ultimaVisita as DiaCivil, DIAS_ATE_ESFRIAR),
			};
		});
}

// ── primeira visita ───────────────────────────────────────────────────

/**
 * A janela em que uma cliente nova decide se volta.
 *
 * Trinta dias. Depois disso ela não é "nova em risco", é sumida — e a mensagem
 * de boas-vindas atrasada soa como cobrança.
 */
export const JANELA_PRIMEIRA_VISITA_DIAS = 30;

/**
 * Cliente nova que não voltou e não tem nada marcado.
 *
 * O detector mais barato do motor: quem veio uma vez e não voltou em trinta
 * dias é quem tem a maior diferença entre "custa nada mandar" e "custa a
 * cliente inteira não mandar".
 */
export function primeiraVisitaEmRisco(
	clientes: readonly ClienteParaVarredura[],
	hoje: DiaCivil,
): Oportunidade[] {
	return clientes
		.filter((c) => c.visitas === 1 && c.primeiraVisita !== null && !c.temAgendamentoFuturo)
		.filter((c) => {
			const dias = diasEntre(c.primeiraVisita as DiaCivil, hoje);
			/**
			 * **Dentro** da janela, não depois. O critério é explícito porque a
			 * implementação óbvia — "passou de trinta dias" — dispara justamente
			 * quando já é tarde.
			 */
			return dias > 0 && dias <= JANELA_PRIMEIRA_VISITA_DIAS;
		})
		.map((c) => {
			const dias = diasEntre(c.primeiraVisita as DiaCivil, hoje);
			return {
				especie: "first_visit_risk" as const,
				clientId: c.clientId,
				valorCents: c.valor12mCents,
				explicacao: `Veio uma vez, há ${dias} ${dias === 1 ? "dia" : "dias"}, e não voltou nem marcou.`,
				validaAte: somarDias(c.primeiraVisita as DiaCivil, JANELA_PRIMEIRA_VISITA_DIAS),
			};
		});
}

// ── dinheiro parado ───────────────────────────────────────────────────

/**
 * Crédito e sessões que a cliente pagou e não usou.
 *
 * É a oportunidade mais fácil de defender numa conversa: o dinheiro já é dela,
 * e a clínica está lembrando. Também é a que mais irrita se mandada cedo — por
 * isso só entra depois de o crédito ficar parado.
 */
export const DIAS_PARA_CREDITO_PARADO = 45;

export function creditoParado(
	clientes: readonly ClienteParaVarredura[],
	hoje: DiaCivil,
): Oportunidade[] {
	return clientes
		.filter((c) => c.creditoCents > 0 || c.sessoesParadas > 0)
		.filter((c) => {
			if (c.ultimaVisita === null) return true;
			return diasEntre(c.ultimaVisita, hoje) >= DIAS_PARA_CREDITO_PARADO;
		})
		.map((c) => ({
			especie: "idle_credit" as const,
			clientId: c.clientId,
			/** O valor é o crédito, não o histórico: é o que está de fato parado. */
			valorCents: c.creditoCents,
			explicacao: fraseDoParado(c),
			validaAte: null,
		}));
}

function fraseDoParado(c: ClienteParaVarredura): string {
	const partes: string[] = [];
	if (c.creditoCents > 0) partes.push(`${emReais(c.creditoCents)} de crédito`);
	if (c.sessoesParadas > 0) {
		partes.push(`${c.sessoesParadas} ${c.sessoesParadas === 1 ? "sessão" : "sessões"} de pacote`);
	}
	return `${partes.join(" e ")} sem usar.`;
}

// ── plano vencendo ────────────────────────────────────────────────────

/** Quantos dias antes do vencimento a renovação vira conversa. */
export const AVISO_DE_PLANO_DIAS = 20;

export function planoVencendo(
	clientes: readonly ClienteParaVarredura[],
	hoje: DiaCivil,
): Oportunidade[] {
	return clientes
		.filter((c) => c.planoVenceEm !== null)
		.filter((c) => {
			const dias = diasEntre(hoje, c.planoVenceEm as DiaCivil);
			return dias >= 0 && dias <= AVISO_DE_PLANO_DIAS;
		})
		.map((c) => {
			const dias = diasEntre(hoje, c.planoVenceEm as DiaCivil);
			return {
				especie: "plan_expiring" as const,
				clientId: c.clientId,
				valorCents: c.creditoCents,
				explicacao:
					dias === 0
						? "O plano vence hoje."
						: `O plano vence em ${dias} ${dias === 1 ? "dia" : "dias"}.`,
				validaAte: c.planoVenceEm,
			};
		});
}

// ── aniversário ───────────────────────────────────────────────────────

/**
 * Quantos dias antes o aniversário entra na fila.
 *
 * Sete, para a recepção ter tempo de escolher o que oferecer. No dia é tarde
 * para preparar e cedo demais para vender: uma mensagem de aniversário com
 * oferta colada é a razão pela qual as pessoas desconfiam de mensagem de
 * aniversário.
 */
export const AVISO_DE_ANIVERSARIO_DIAS = 7;

export function aniversariantes(
	clientes: readonly ClienteParaVarredura[],
	hoje: DiaCivil,
): Oportunidade[] {
	return clientes
		.filter((c) => c.aniversario !== null)
		.map((c) => ({ c, dias: diasAteOAniversario(c.aniversario as DiaCivil, hoje) }))
		.filter(({ dias }) => dias >= 0 && dias <= AVISO_DE_ANIVERSARIO_DIAS)
		.map(({ c, dias }) => ({
			especie: "birthday" as const,
			clientId: c.clientId,
			valorCents: c.valor12mCents,
			explicacao: dias === 0 ? "Faz aniversário hoje." : `Faz aniversário em ${dias} dias.`,
			validaAte: somarDias(hoje, dias),
		}));
}

/**
 * Dias até o próximo aniversário.
 *
 * Ignora o ano da data de nascimento, e trata 29 de fevereiro como 28 em ano
 * comum — senão a cliente nascida em ano bissexto some da fila em três anos de
 * cada quatro.
 */
export function diasAteOAniversario(nascimento: DiaCivil, hoje: DiaCivil): number {
	const [, mes, dia] = nascimento.split("-").map(Number) as [number, number, number];
	const anoAtual = Number(hoje.slice(0, 4));

	for (const ano of [anoAtual, anoAtual + 1]) {
		const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
		const alvo = new Date(Date.UTC(ano, mes - 1, Math.min(dia, ultimoDia)))
			.toISOString()
			.slice(0, 10);
		const dias = diasEntre(hoje, alvo);
		if (dias >= 0) return dias;
	}
	return Number.POSITIVE_INFINITY;
}

// ── pós-procedimento ──────────────────────────────────────────────────

/**
 * O retorno de avaliação, poucos dias depois do procedimento.
 *
 * Não é venda: é a clínica perguntando como ficou. É também o momento em que um
 * problema é barato de resolver — e o único contato do motor que a cliente
 * costuma agradecer.
 */
export const DIAS_DE_POS_PROCEDIMENTO = 3;

export interface AtendimentoRecente {
	clientId: string;
	servico: string;
	dia: DiaCivil;
	/** Se o serviço pede acompanhamento. Nem todo procedimento pede. */
	pedeAcompanhamento: boolean;
}

export function posProcedimento(
	recentes: readonly AtendimentoRecente[],
	hoje: DiaCivil,
): Oportunidade[] {
	return recentes
		.filter((a) => a.pedeAcompanhamento)
		.filter((a) => diasEntre(a.dia, hoje) === DIAS_DE_POS_PROCEDIMENTO)
		.map((a) => ({
			especie: "post_procedure" as const,
			clientId: a.clientId,
			/** Sem valor: não é venda. Ordenar por dinheiro aqui seria mentir. */
			valorCents: 0,
			explicacao: `${a.servico} foi há ${DIAS_DE_POS_PROCEDIMENTO} dias.`,
			validaAte: somarDias(a.dia, DIAS_DE_POS_PROCEDIMENTO + 2),
		}));
}

// ── buraco na agenda ──────────────────────────────────────────────────

export interface VagaNaAgenda {
	dia: DiaCivil;
	professionalId: string;
	horasVagas: number;
	horasTotais: number;
}

/**
 * A partir de quanto tempo vago o dia vira oportunidade.
 *
 * Metade da agenda. Abaixo disso é um dia normal com respiro, e transformar
 * respiro em alarme faz a clínica parar de olhar os alarmes.
 */
export const OCUPACAO_MINIMA = 0.5;

export function buracosNaAgenda(vagas: readonly VagaNaAgenda[]): Oportunidade[] {
	return vagas
		.filter((v) => v.horasTotais > 0 && v.horasVagas / v.horasTotais > 1 - OCUPACAO_MINIMA)
		.map((v) => {
			const pct = Math.round((v.horasVagas / v.horasTotais) * 100);
			return {
				especie: "schedule_gap" as const,
				/** É da clínica, não de uma cliente. */
				clientId: "",
				valorCents: 0,
				explicacao: `${v.dia}: ${v.horasVagas}h de ${v.horasTotais}h vagas — ${pct}% da agenda.`,
				validaAte: v.dia,
			};
		});
}

// ── a varredura inteira ───────────────────────────────────────────────

export interface EntradaDaVarredura {
	clientes: readonly ClienteParaVarredura[];
	recentes: readonly AtendimentoRecente[];
	vagas: readonly VagaNaAgenda[];
	retornosDevidos: readonly Oportunidade[];
}

/**
 * Roda todos os detectores.
 *
 * **Quem sumiu não recebe sinal de risco.** É a regra que atravessa o módulo, e
 * ela é aplicada aqui, no fim, em vez de repetida em cada detector: repetida,
 * o detector novo esquece.
 */
export function varrer(e: EntradaDaVarredura, hoje: DiaCivil): Oportunidade[] {
	const sumiu = new Set(
		e.clientes
			.filter((c) => c.ultimaVisita !== null && diasEntre(c.ultimaVisita, hoje) > DIAS_PARA_SUMIR)
			.map((c) => c.clientId),
	);

	const deRisco: EspecieDeOportunidade[] = [
		"return_due",
		"first_visit_risk",
		"idle_credit",
		"plan_expiring",
		"post_procedure",
	];

	const todas = [
		...e.retornosDevidos,
		...sumidas(e.clientes, hoje),
		...primeiraVisitaEmRisco(e.clientes, hoje),
		...creditoParado(e.clientes, hoje),
		...planoVencendo(e.clientes, hoje),
		...aniversariantes(e.clientes, hoje),
		...posProcedimento(e.recentes, hoje),
		...buracosNaAgenda(e.vagas),
	];

	return todas.filter((o) => !(deRisco.includes(o.especie) && sumiu.has(o.clientId)));
}
