import { comClinica } from "@pelevia/app-kit";
import {
	agruparPorPeriodo,
	dia as diaDe,
	fraseDaVaga,
	hora,
	instanteLocal,
	type LinhaDaAgenda,
	type LinhaDeVaga,
	legendaDeProfissionais,
	montarMes,
	montarSemana,
	resumirDia,
	segundaDaSemana,
	situacaoNaTela,
} from "@pelevia/core";
import { lerDiaDaAgenda, lerOcupacaoDoMes, lerSemanaDaAgenda } from "@pelevia/tenancy";
import Link from "next/link";
import { Mes, Semana } from "./visoes";

export const metadata = { title: "Agenda · Pelevia" };

/**
 * O dia, agrupado por período — a mesma forma do mockup publicado.
 *
 * Tabela, não grade. Schedule-X entra na Task 14b, onde há semana e mês;
 * desenhar uma tabela com biblioteca de calendário traria a identidade dela
 * para uma tela que deliberadamente não tem grade nem bloco colorido.
 */

const DIA_LONGO = new Intl.DateTimeFormat("pt-BR", {
	weekday: "long",
	day: "numeric",
	month: "long",
	timeZone: "America/Sao_Paulo",
});

/**
 * Primeira letra maiúscula, e só ela.
 *
 * O `capitalize` do CSS maiúsculiza **cada palavra**, e "Sexta-Feira, 21 De
 * Agosto" não é português. Em pt-BR, dia da semana e mês são minúsculos.
 */
function comInicialMaiuscula(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

type Visao = "dia" | "semana" | "mes";

export default async function Agenda({
	searchParams,
}: {
	searchParams: Promise<{ dia?: string; visao?: string }>;
}) {
	const { dia: diaParam, visao: visaoParam } = await searchParams;
	const hoje = diaDe(new Date());
	const alvo = /^\d{4}-\d{2}-\d{2}$/.test(diaParam ?? "") ? (diaParam as string) : hoje;
	const visao: Visao =
		visaoParam === "semana" || visaoParam === "mes" ? (visaoParam as Visao) : "dia";

	if (visao === "semana") return <VisaoSemana alvo={alvo} />;
	if (visao === "mes") return <VisaoMes alvo={alvo} />;

	const inicio = instanteLocal(alvo, "00:00");
	const fim = instanteLocal(somarDias(alvo, 1), "00:00");

	const { atendimentos, bloqueios, naListaDeEspera } = await comClinica("agenda.read", (tx) =>
		lerDiaDaAgenda(tx, inicio, fim),
	);

	/**
	 * Um cancelamento vira **linha de vaga**, não ausência de linha. Buraco que
	 * aparece como espaço em branco não é notado por quem passa os olhos na tela
	 * de manhã — e o buraco é justamente o que o motor precisa que alguém veja.
	 */
	const linhas: LinhaDaAgenda[] = [
		...atendimentos
			.filter((a) => a.status !== "cancelled")
			.map((a): LinhaDaAgenda => ({ tipo: "atendimento", ...a })),
		...atendimentos
			.filter((a) => a.status === "cancelled")
			.map(
				(a): LinhaDeVaga => ({
					tipo: "vaga",
					id: a.id,
					startsAt: a.startsAt,
					endsAt: a.endsAt,
					profissional: a.profissional,
					canceladaPor: a.cliente,
					// O aviso à lista de espera é a Task 15. Até lá a tela mostra
					// quantas pessoas esperam, que é verdade hoje.
					avisadas: 0,
					avisadasAs: null,
					naListaDeEspera,
				}),
			),
		...bloqueios.map((b): LinhaDaAgenda => ({ tipo: "bloqueio", ...b })),
	];

	const grupos = agruparPorPeriodo(linhas);
	const resumo = resumirDia(linhas);

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">
					{comInicialMaiuscula(DIA_LONGO.format(inicio))}
				</h1>
				<span className="text-caption-sm text-muted">{resumo.frase}</span>
				<nav className="ml-auto flex items-center gap-sm">
					<Link href={`/agenda?dia=${somarDias(alvo, -1)}`} className={NAV}>
						Anterior
					</Link>
					<Link href="/agenda" className={NAV}>
						Hoje
					</Link>
					<Link href={`/agenda?dia=${somarDias(alvo, 1)}`} className={NAV}>
						Próximo
					</Link>
					<Link href="/agenda/sincronizacao" className={NAV}>
						Google
					</Link>
				</nav>
			</div>

			<div className="mt-lg">
				<Abas alvo={alvo} atual="dia" />
			</div>

			<table className="w-full border-collapse max-w-[980px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className={TH}>Hora</th>
						<th className={TH}>Cliente</th>
						<th className={TH}>Serviço</th>
						<th className={TH}>Profissional</th>
						<th className={TH}>Situação</th>
					</tr>
				</thead>
				<tbody>
					{grupos.map((g) => (
						<Fragmento key={g.periodo} rotulo={g.rotulo} linhas={g.linhas} />
					))}
					{grupos.length === 0 ? (
						<tr>
							<td colSpan={5} className="h-row-roomy text-body-sm text-muted">
								Nenhum atendimento neste dia.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>
		</>
	);
}

const NAV =
	"h-xl px-md inline-flex items-center rounded-full border border-hairline text-caption-sm " +
	"text-ink-body hover:border-border-strong transition-colors";

const TH = "text-left text-micro text-muted font-medium py-sm";

function Fragmento({ rotulo, linhas }: { rotulo: string; linhas: LinhaDaAgenda[] }) {
	return (
		<>
			<tr>
				<td colSpan={5} className="pt-lg pb-xs">
					<span className="text-micro text-muted-soft uppercase tracking-[0.4px]">{rotulo}</span>
				</td>
			</tr>
			{linhas.map((l) => (
				<Linha key={`${l.tipo}-${l.id}`} linha={l} />
			))}
		</>
	);
}

function Linha({ linha }: { linha: LinhaDaAgenda }) {
	if (linha.tipo === "vaga") {
		return (
			<tr className="border-b border-hairline-soft bg-surface-soft">
				<td className="h-row-default text-body-sm text-ink tabular-nums align-top pt-md">
					{hora(linha.startsAt)}
				</td>
				<td colSpan={3} className="h-row-default align-top pt-md">
					<span className="text-body-sm text-ink-body">{fraseDaVaga(linha)}</span>
				</td>
				<td className="h-row-default text-caption-sm text-muted align-top pt-md">Aguardando</td>
			</tr>
		);
	}

	if (linha.tipo === "bloqueio") {
		return (
			<tr className="border-b border-hairline-soft">
				<td className="h-row-default text-body-sm text-muted tabular-nums">
					{hora(linha.startsAt)}
				</td>
				{/* O título do compromisso pessoal não aparece: agenda de alguém
				    não é assunto da clínica. */}
				<td colSpan={3} className="h-row-default text-body-sm text-muted-soft italic">
					Bloqueio vindo do Google
				</td>
				<td className="h-row-default text-caption-sm text-muted-soft">{linha.profissional}</td>
			</tr>
		);
	}

	const situacao = situacaoNaTela(linha.status);
	return (
		<tr className="border-b border-hairline-soft hover:bg-surface-soft">
			<td className="h-row-default text-body-sm text-ink tabular-nums">{hora(linha.startsAt)}</td>
			<td className="h-row-default text-body-sm text-ink">{linha.cliente}</td>
			<td className="h-row-default text-body-sm text-ink-body">{linha.servico}</td>
			<td className="h-row-default text-body-sm text-ink-body">{linha.profissional}</td>
			<td className="h-row-default text-caption-sm">
				<span className={situacao === "Faltou" ? "text-error" : "text-ink-body"}>{situacao}</span>
			</td>
		</tr>
	);
}

// ── as três escalas, na mesma superfície ──────────────────────────────

function Abas({ alvo, atual }: { alvo: string; atual: Visao }) {
	const abas: Array<{ visao: Visao; rotulo: string }> = [
		{ visao: "dia", rotulo: "Dia" },
		{ visao: "semana", rotulo: "Semana" },
		{ visao: "mes", rotulo: "Mês" },
	];
	return (
		<nav className="flex gap-lg border-b border-hairline-soft mb-lg">
			{abas.map((a) => (
				<Link
					key={a.visao}
					href={`/agenda?dia=${alvo}&visao=${a.visao}`}
					aria-current={a.visao === atual ? "page" : undefined}
					className={`pb-md text-title -mb-px border-b-2 transition-colors ${
						a.visao === atual
							? "text-ink font-semibold border-ink"
							: "text-muted font-medium border-transparent hover:text-ink"
					}`}
				>
					{a.rotulo}
				</Link>
			))}
		</nav>
	);
}

async function VisaoSemana({ alvo }: { alvo: string }) {
	const segunda = segundaDaSemana(alvo);
	const inicio = instanteLocal(segunda, "00:00");
	const fim = instanteLocal(somarDias(segunda, 7), "00:00");

	const { itens, profissionais } = await comClinica("agenda.read", (tx) =>
		lerSemanaDaAgenda(tx, inicio, fim),
	);

	const grade = montarSemana(alvo, itens);
	const legenda = legendaDeProfissionais(profissionais);

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Semana</h1>
				<span className="text-caption-sm text-muted tabular-nums">
					{segunda.split("-").reverse().join("/")} a{" "}
					{somarDias(segunda, 6).split("-").reverse().join("/")}
				</span>
				<nav className="ml-auto flex items-center gap-sm">
					<Link href={`/agenda?visao=semana&dia=${somarDias(segunda, -7)}`} className={NAV}>
						Anterior
					</Link>
					<Link href="/agenda?visao=semana" className={NAV}>
						Esta semana
					</Link>
					<Link href={`/agenda?visao=semana&dia=${somarDias(segunda, 7)}`} className={NAV}>
						Próxima
					</Link>
				</nav>
			</div>
			<div className="mt-lg">
				<Abas alvo={alvo} atual="semana" />
			</div>
			<Semana grade={grade} profissionais={legenda} />
		</>
	);
}

async function VisaoMes({ alvo }: { alvo: string }) {
	const ano = Number(alvo.slice(0, 4));
	const mes = Number(alvo.slice(5, 7));
	const primeiro = `${alvo.slice(0, 7)}-01`;
	// Uma semana de folga dos dois lados cobre as células vizinhas da grade.
	const inicio = instanteLocal(somarDias(primeiro, -7), "00:00");
	const fim = instanteLocal(somarDias(primeiro, 42), "00:00");

	const porDia = await comClinica("agenda.read", (tx) =>
		lerOcupacaoDoMes(tx, inicio, fim, "America/Sao_Paulo"),
	);
	const celulas = montarMes(ano, mes, porDia);

	const anterior = mes === 1 ? `${ano - 1}-12-01` : `${ano}-${String(mes - 1).padStart(2, "0")}-01`;
	const proximo = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, "0")}-01`;

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">
					{comInicialMaiuscula(MES_LONGO.format(new Date(Date.UTC(ano, mes - 1, 15))))}
				</h1>
				<nav className="ml-auto flex items-center gap-sm">
					<Link href={`/agenda?visao=mes&dia=${anterior}`} className={NAV}>
						Anterior
					</Link>
					<Link href="/agenda?visao=mes" className={NAV}>
						Este mês
					</Link>
					<Link href={`/agenda?visao=mes&dia=${proximo}`} className={NAV}>
						Próximo
					</Link>
				</nav>
			</div>
			<div className="mt-lg">
				<Abas alvo={alvo} atual="mes" />
			</div>
			<Mes celulas={celulas} />
		</>
	);
}

const MES_LONGO = new Intl.DateTimeFormat("pt-BR", {
	month: "long",
	year: "numeric",
	timeZone: "UTC",
});
