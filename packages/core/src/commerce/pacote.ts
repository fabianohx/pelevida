/**
 * Pacote de sessões: escolher qual gastar, e quando não gastar nenhum.
 *
 * A regra que dá nome à tarefa — **sessão baixa no atendimento, nunca na
 * marcação** — é garantida no banco, por chave estrangeira. Aqui mora a
 * decisão que o banco não toma: entre três pacotes válidos do mesmo serviço,
 * qual é o certo.
 */

export interface SaldoDePacote {
	id: string;
	clientId: string;
	serviceId: string;
	sessionsTotal: number;
	sessionsUsed: number;
	sessionsLeft: number;
	/** Nulo = não vence. */
	expiresAt: Date | null;
	compradoEm: Date;
}

export type MotivoDeNaoConsumir = "sem_pacote" | "todos_vencidos" | "todos_zerados";

export type EscolhaDePacote =
	| { usa: true; pacote: SaldoDePacote }
	| { usa: false; motivo: MotivoDeNaoConsumir; mensagem: string };

/**
 * Qual pacote gastar.
 *
 * **O que vence primeiro.** Gastar o pacote sem validade enquanto outro
 * caminha para o vencimento é como a cliente perde sessão que pagou — e a
 * clínica só descobre no dia em que ela reclama.
 *
 * Empate entre dois que vencem no mesmo dia: o mais antigo. Empate ali
 * também: o de menor saldo, para fechar pacote em vez de deixar três abertos
 * com uma sessão cada.
 */
export function escolherPacote(
	saldos: readonly SaldoDePacote[],
	serviceId: string,
	hoje: Date,
): EscolhaDePacote {
	const doServico = saldos.filter((s) => s.serviceId === serviceId);
	if (doServico.length === 0) {
		return { usa: false, motivo: "sem_pacote", mensagem: "Sem pacote para este serviço." };
	}

	const comSaldo = doServico.filter((s) => s.sessionsLeft > 0);
	if (comSaldo.length === 0) {
		return { usa: false, motivo: "todos_zerados", mensagem: "O pacote já foi todo usado." };
	}

	const validos = comSaldo.filter((s) => !venceu(s, hoje));
	if (validos.length === 0) {
		return { usa: false, motivo: "todos_vencidos", mensagem: "O pacote venceu." };
	}

	const ordenados = [...validos].sort(
		(a, b) =>
			ordemDeVencimento(a) - ordemDeVencimento(b) ||
			a.compradoEm.getTime() - b.compradoEm.getTime() ||
			a.sessionsLeft - b.sessionsLeft,
	);

	return { usa: true, pacote: ordenados[0] as SaldoDePacote };
}

export function venceu(s: SaldoDePacote, hoje: Date): boolean {
	if (s.expiresAt === null) return false;
	/** Vence no fim do dia: o pacote que vence hoje ainda vale hoje. */
	return s.expiresAt.getTime() < zerarHora(hoje).getTime();
}

function zerarHora(d: Date): Date {
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Sem validade vai por último na fila do vencimento, não primeiro. */
function ordemDeVencimento(s: SaldoDePacote): number {
	return s.expiresAt === null ? Number.POSITIVE_INFINITY : s.expiresAt.getTime();
}

/** A frase da tela. Mostra a conta, como todo número do produto. */
export function fraseDoSaldo(s: SaldoDePacote): string {
	const base = `${s.sessionsLeft} de ${s.sessionsTotal} ${
		s.sessionsTotal === 1 ? "sessão" : "sessões"
	}`;
	if (s.expiresAt === null) return base;
	return `${base} · vence em ${s.expiresAt.toLocaleDateString("pt-BR", { timeZone: "UTC" })}`;
}

// ── o sinal que o motor lê ────────────────────────────────────────────

/**
 * Cliente queimando pacote e sem comprar.
 *
 * É o sinal mais traiçoeiro do negócio: a agenda parece ótima — ela vem toda
 * semana — e a receita dela parou meses atrás. Quem olha a agenda não vê nada
 * de errado, e é por isso que o motor precisa desta pergunta feita
 * explicitamente.
 *
 * Os limiares são os do protótipo (`scripts/risco_queda.py`, sinal `parou`).
 * A paridade completa é da Task 28; aqui está a forma do sinal, para o pacote
 * já nascer sabendo alimentá-lo.
 */
export const MIN_VALOR_PARADA_CENTS = 500_000;
export const MIN_DIAS_SEM_COMPRAR = 45;

export interface PerfilDeConsumo {
	clientId: string;
	/** Receita dos últimos 12 meses, em centavos. */
	valor12mCents: number;
	/** Dias desde a última compra. Nulo se nunca comprou. */
	diasSemComprar: number | null;
	/** Mediana de dias entre compras. Nulo com menos de três compras. */
	cicloDeCompraDias: number | null;
	/** Sessões consumidas na janela recente. */
	sessoesRecentes: number;
}

export interface SinalDeParada {
	clientId: string;
	parou: boolean;
	/** A conta, para a tela mostrar em vez de só o veredicto. */
	explicacao: string;
}

export function pararamDeComprar(perfis: readonly PerfilDeConsumo[]): SinalDeParada[] {
	return perfis.map((p) => {
		const parou =
			p.valor12mCents >= MIN_VALOR_PARADA_CENTS &&
			p.cicloDeCompraDias !== null &&
			p.diasSemComprar !== null &&
			p.diasSemComprar >= 2 * p.cicloDeCompraDias &&
			p.diasSemComprar >= MIN_DIAS_SEM_COMPRAR;

		return { clientId: p.clientId, parou, explicacao: explicar(p, parou) };
	});
}

function explicar(p: PerfilDeConsumo, parou: boolean): string {
	if (p.cicloDeCompraDias === null) return "Poucas compras para haver um ritmo.";
	if (p.diasSemComprar === null) return "Nunca comprou.";

	const ritmo = `comprava a cada ${Math.round(p.cicloDeCompraDias)} dias`;
	const parada = `${p.diasSemComprar} dias sem comprar`;

	if (!parou) return `${parada}, ${ritmo}.`;

	/**
	 * Quando ela continua vindo, a frase diz isso — é a informação que muda a
	 * conversa: não é uma cliente sumida, é uma cliente gastando saldo.
	 */
	const vindo =
		p.sessoesRecentes > 0
			? ` Continua vindo: ${p.sessoesRecentes} ${
					p.sessoesRecentes === 1 ? "sessão" : "sessões"
				} de pacote no período.`
			: "";

	return `${parada}, ${ritmo}.${vindo}`;
}

/**
 * O caso exato do critério: queimando pacote, sem comprar.
 *
 * Separado de `pararamDeComprar` porque é a fatia que muda o que se diz à
 * cliente. Quem parou e sumiu recebe uma mensagem de reativação; quem parou e
 * continua vindo recebe uma conversa sobre renovar — e mandar a primeira para
 * a segunda é dizer "sentimos sua falta" para quem esteve lá ontem.
 */
export function queimandoPacoteSemComprar(perfis: readonly PerfilDeConsumo[]): SinalDeParada[] {
	const porCliente = new Map(perfis.map((p) => [p.clientId, p]));
	return pararamDeComprar(perfis).filter(
		(s) => s.parou && (porCliente.get(s.clientId)?.sessoesRecentes ?? 0) > 0,
	);
}
