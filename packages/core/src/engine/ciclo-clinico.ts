import type { DiaCivil } from "./comportamental";

/**
 * A régua A: ciclo clínico.
 *
 * Responde uma pergunta diferente da régua comportamental. Aquela pergunta se
 * a **relação** esfriou; esta pergunta se **biologicamente** é hora de voltar.
 * Uma cliente pode estar vindo toda semana e ainda assim estar atrasada na
 * toxina — e pode estar sumida há dois meses sem que nada esteja atrasado,
 * porque o preenchimento dela dura seis.
 *
 * As duas juntas é o motor. Uma só é meia resposta.
 */

/**
 * De onde veio o intervalo.
 *
 * Aparece na tela, e aparece porque a clínica precisa saber em quem confiar.
 * `clinical` é literatura, `market` é o que a concorrência pratica sem base
 * publicada, `clinic` é o que esta clínica decidiu. Mostrar os três como se
 * fossem a mesma coisa é convidar a profissional a discutir o número errado.
 */
export type FonteDoIntervalo = "clinical" | "market" | "clinic";

export const NOME_DA_FONTE: Record<FonteDoIntervalo, string> = {
	clinical: "Literatura clínica",
	market: "Prática de mercado",
	clinic: "Definido pela clínica",
};

/**
 * Como o retorno se comporta.
 *
 * `rebooking` é a maioria: acabou o efeito, marca de novo. `weekly_reminder` é
 * o GLP-1 — a cliente aplica **em casa, toda semana**, e tratá-lo como
 * reagendamento produziria um convite mensal para vir à clínica fazer algo que
 * ela faz sozinha. É a diferença entre lembrar e importunar.
 */
export type ComportamentoDoRetorno = "rebooking" | "weekly_reminder" | "none";

export interface CicloDoServico {
	/** Nulo quando o serviço não tem ciclo de retorno. */
	intervaloDias: number | null;
	fonte: FonteDoIntervalo;
	comportamento: ComportamentoDoRetorno;
}

/**
 * A semente, da tabela de pesquisa (`.fabs-orch/research/SINTESE.md`).
 *
 * São **valores iniciais**, não verdade: a clínica sobrescreve por serviço, e
 * o que ela escrever passa a valer com `fonte = 'clinic'`. Semente que não pode
 * ser mudada é semente que a profissional aprende a ignorar.
 *
 * Onde a pesquisa dá faixa, a semente é o **começo** dela. Errar para o cedo
 * gera um convite que a cliente adia; errar para o tarde gera um convite
 * depois de ela já ter procurado outra clínica.
 */
export const SEMENTE: ReadonlyArray<{ padrao: RegExp; ciclo: CicloDoServico }> = [
	{
		padrao: /glp|semaglutida|tirzepatida|ozempic|mounjaro|wegovy/i,
		ciclo: { intervaloDias: 7, fonte: "clinical", comportamento: "weekly_reminder" },
	},
	{
		padrao: /toxina|botox|botulin|dysport|xeomin/i,
		/** 3 a 4 meses, mínimo 12 semanas. */
		ciclo: { intervaloDias: 90, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /preench|filler|[áa]cido hialur/i,
		/** 4 a 6 meses. */
		ciclo: { intervaloDias: 120, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /bioestimul|sculptra|radiesse/i,
		/** Série de 2 a 3 sessões a cada 4 a 6 semanas. */
		ciclo: { intervaloDias: 28, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /skinboost/i,
		ciclo: { intervaloDias: 30, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /laser|ipl|luz intensa/i,
		/** 2 a 3 sessões a cada 3 a 4 semanas. */
		ciclo: { intervaloDias: 21, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /peeling|[áa]cido (mand[ée]lico|salic[íi]lico|glic[óo]lico)/i,
		ciclo: { intervaloDias: 28, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /microagulh|dermapen/i,
		/** 6+ sessões a cada 4 a 6 semanas. */
		ciclo: { intervaloDias: 28, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /criolip[óo]lise|coolsculpt/i,
		/** Mínimo 2 sessões, 4 a 8 semanas. */
		ciclo: { intervaloDias: 28, fonte: "clinical", comportamento: "rebooking" },
	},
	{
		padrao: /radiofrequ|ultraform|ultrassom microfocado|hifu/i,
		/**
		 * Sem intervalo publicado que se sustente: a literatura fala de protocolo
		 * por aparelho, não de ciclo. Trinta dias é o que o mercado pratica, e
		 * está rotulado como tal.
		 */
		ciclo: { intervaloDias: 30, fonte: "market", comportamento: "rebooking" },
	},
	{
		padrao: /limpeza de pele|hidrata[çc][ãa]o facial|drenagem/i,
		ciclo: { intervaloDias: 30, fonte: "market", comportamento: "rebooking" },
	},
];

/** Sem ciclo conhecido: o motor não inventa um. */
export const SEM_CICLO: CicloDoServico = {
	intervaloDias: null,
	fonte: "market",
	comportamento: "none",
};

/**
 * O ciclo de um serviço.
 *
 * A sobrescrita da clínica ganha **sempre**, inclusive para dizer "este serviço
 * não tem retorno". Semente que a clínica não consegue desligar vira convite
 * indevido toda semana.
 */
export function cicloDoServico(
	nome: string,
	sobrescrita?: { intervaloDias: number | null; definidoPelaClinica: boolean },
): CicloDoServico {
	if (sobrescrita?.definidoPelaClinica) {
		return {
			intervaloDias: sobrescrita.intervaloDias,
			fonte: "clinic",
			comportamento: sobrescrita.intervaloDias === null ? "none" : "rebooking",
		};
	}

	for (const s of SEMENTE) {
		if (s.padrao.test(nome)) return s.ciclo;
	}
	return SEM_CICLO;
}

// ── o disparo ─────────────────────────────────────────────────────────

/**
 * Quantos dias antes do fim do ciclo o convite sai.
 *
 * A pesquisa diz 10 a 15 dias **antes**, não depois. Depois já é atraso: o
 * efeito acabou, a cliente notou, e quem procura solução para um problema que
 * já dói costuma procurar em qualquer lugar.
 */
export const ANTECEDENCIA_MIN_DIAS = 10;
export const ANTECEDENCIA_MAX_DIAS = 15;

export interface UltimoAtendimento {
	clientId: string;
	serviceId: string;
	servico: string;
	dia: DiaCivil;
	ciclo: CicloDoServico;
}

export type SituacaoDoCiclo = "cedo" | "na_janela" | "vencido" | "sem_ciclo";

export interface RetornoDevido {
	clientId: string;
	serviceId: string;
	servico: string;
	situacao: SituacaoDoCiclo;
	/** Quando o ciclo termina. Nulo sem ciclo. */
	venceEm: DiaCivil | null;
	/** Negativo = já passou. */
	diasAteVencer: number | null;
	fonte: FonteDoIntervalo;
	explicacao: string;
}

function diasEntre(de: DiaCivil, ate: DiaCivil): number {
	const dia = 24 * 60 * 60 * 1000;
	return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / dia);
}

function somarDias(dia: DiaCivil, n: number): DiaCivil {
	const d = new Date(`${dia}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

export function avaliarCiclo(u: UltimoAtendimento, hoje: DiaCivil): RetornoDevido {
	const base = {
		clientId: u.clientId,
		serviceId: u.serviceId,
		servico: u.servico,
		fonte: u.ciclo.fonte,
	};

	if (u.ciclo.intervaloDias === null || u.ciclo.comportamento === "none") {
		return {
			...base,
			situacao: "sem_ciclo",
			venceEm: null,
			diasAteVencer: null,
			explicacao: `${u.servico} não tem ciclo de retorno definido.`,
		};
	}

	const venceEm = somarDias(u.dia, u.ciclo.intervaloDias);
	const diasAteVencer = diasEntre(hoje, venceEm);

	/**
	 * GLP-1 nunca entra na fila de reagendamento.
	 *
	 * A cliente aplica em casa, toda semana. Um convite para "voltar à clínica"
	 * é um convite para fazer o que ela já faz sozinha — e é assim que uma
	 * automação bem-intencionada vira motivo de bloqueio no WhatsApp.
	 */
	if (u.ciclo.comportamento === "weekly_reminder") {
		return {
			...base,
			situacao: diasAteVencer <= 0 ? "vencido" : "cedo",
			venceEm,
			diasAteVencer,
			explicacao:
				diasAteVencer <= 0
					? `Lembrete de aplicação: a semana de ${u.servico} fecha hoje.`
					: `Lembrete de aplicação em ${diasAteVencer} ${diasAteVencer === 1 ? "dia" : "dias"}.`,
		};
	}

	const situacao: SituacaoDoCiclo =
		diasAteVencer < 0 ? "vencido" : diasAteVencer <= ANTECEDENCIA_MAX_DIAS ? "na_janela" : "cedo";

	return {
		...base,
		situacao,
		venceEm,
		diasAteVencer,
		explicacao: explicar(u, hoje, diasAteVencer),
	};
}

function explicar(u: UltimoAtendimento, hoje: DiaCivil, dias: number): string {
	const intervalo = u.ciclo.intervaloDias as number;
	const desde = diasEntre(u.dia, hoje);
	const conta = `${u.servico} foi há ${desde} dias e o ciclo é de ${intervalo}`;

	if (dias < 0) {
		const atraso = -dias;
		return `${conta} — ${atraso} ${atraso === 1 ? "dia" : "dias"} de atraso.`;
	}
	if (dias === 0) return `${conta} — fecha hoje.`;
	return `${conta} — fecha em ${dias} ${dias === 1 ? "dia" : "dias"}.`;
}

/**
 * A varredura: quem está na janela de convite.
 *
 * **Vencido entra junto.** O convite ideal sai antes, mas quem já passou do
 * ciclo é exatamente quem mais precisa ser chamada — e deixá-la de fora porque
 * "perdemos a janela" é perder a cliente para não admitir o atraso.
 *
 * GLP-1 fica de fora desta fila: é lembrete, não reagendamento, e vai por outro
 * caminho.
 */
export function varrerCiclos(
	ultimos: readonly UltimoAtendimento[],
	hoje: DiaCivil,
): RetornoDevido[] {
	return (
		ultimos
			.map((u) => avaliarCiclo(u, hoje))
			.filter((r) => r.situacao === "na_janela" || r.situacao === "vencido")
			.filter((r) => {
				const u = ultimos.find((x) => x.clientId === r.clientId && x.serviceId === r.serviceId);
				return u?.ciclo.comportamento === "rebooking";
			})
			/** O mais atrasado primeiro: é quem está mais perto de sumir. */
			.sort((a, b) => (a.diasAteVencer as number) - (b.diasAteVencer as number))
	);
}

/** Os lembretes semanais, que são outra fila e outro tom. */
export function varrerLembretesSemanais(
	ultimos: readonly UltimoAtendimento[],
	hoje: DiaCivil,
): RetornoDevido[] {
	return ultimos
		.filter((u) => u.ciclo.comportamento === "weekly_reminder")
		.map((u) => avaliarCiclo(u, hoje))
		.filter((r) => r.situacao === "vencido");
}
