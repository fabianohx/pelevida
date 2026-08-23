import { dia as diaDe, hora, instanteLocal } from "@pelevia/core";
import { lerDiaDaProfissional } from "@pelevia/tenancy";
import Link from "next/link";
import { comoProfissional } from "../../../lib/pro";

export const metadata = { title: "Hoje · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * A lista do dia. É a tela inicial e quase a única.
 *
 * Nada de venda, nada de financeiro, nada de relatório — não por enxugamento
 * de escopo, mas porque a profissional abre isto de luva, entre uma cliente e
 * outra, e cada item a mais é um toque errado. O que ela precisa saber em três
 * segundos: quem é a próxima, e o que já está feito.
 */

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

const DIA_LONGO = new Intl.DateTimeFormat("pt-BR", {
	weekday: "long",
	day: "numeric",
	month: "long",
	timeZone: "America/Sao_Paulo",
});

function comInicialMaiuscula(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function Hoje({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
	const { dia: diaParam } = await searchParams;
	const hoje = diaDe(new Date());
	const alvo = /^\d{4}-\d{2}-\d{2}$/.test(diaParam ?? "") ? (diaParam as string) : hoje;

	const linhas = await comoProfissional((tx, ctx) =>
		lerDiaDaProfissional(
			tx,
			ctx.professionalId,
			instanteLocal(alvo, "00:00"),
			instanteLocal(somarDias(alvo, 1), "00:00"),
		),
	);

	const feitos = linhas.filter((l) => l.jaConcluido).length;
	const faltas = linhas.filter((l) => l.status === "no_show").length;

	return (
		<main className="mx-auto max-w-[560px] px-lg pb-section pt-xl">
			<header className="mb-lg">
				<h1 className="m-0 text-display-lg font-semibold tracking-[-0.3px]">
					{alvo === hoje
						? "Hoje"
						: comInicialMaiuscula(DIA_LONGO.format(new Date(`${alvo}T12:00:00Z`)))}
				</h1>
				<p className="mt-xs text-caption-sm text-muted">{resumo(linhas.length, feitos, faltas)}</p>
			</header>

			{linhas.length === 0 ? (
				<p className="text-body-sm text-muted">Nenhum atendimento marcado.</p>
			) : (
				<ul className="m-0 flex list-none flex-col gap-sm p-0">
					{linhas.map((l) => (
						<li key={l.id}>
							<Link
								href={`/atendimento/${l.id}`}
								className="flex items-center gap-md rounded-md border border-hairline bg-surface-card px-lg py-md no-underline"
							>
								<span className="w-[52px] shrink-0 text-body-sm font-medium tabular-nums text-ink">
									{hora(l.startsAt)}
								</span>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-body-sm font-medium text-ink">
										{l.cliente}
									</span>
									<span className="block truncate text-caption-sm text-muted">{l.servico}</span>
								</span>
								<Marca linha={l} />
							</Link>
						</li>
					))}
				</ul>
			)}

			<nav className="mt-xl flex gap-sm">
				<Link href={`/hoje?dia=${somarDias(alvo, -1)}`} className={NAV}>
					Ontem
				</Link>
				{alvo !== hoje && (
					<Link href="/hoje" className={NAV}>
						Hoje
					</Link>
				)}
				<Link href={`/hoje?dia=${somarDias(alvo, 1)}`} className={NAV}>
					Amanhã
				</Link>
			</nav>
		</main>
	);
}

const NAV =
	"inline-flex items-center rounded-full border border-hairline px-lg py-sm text-caption-sm text-ink no-underline";

/**
 * Uma frase, não três números soltos.
 *
 * "8 atendimentos · 3 feitos · 1 falta" obriga a somar de cabeça para saber
 * quanto falta, e quanto falta é a única pergunta que ela tem às 15h.
 */
function resumo(total: number, feitos: number, faltas: number): string {
	if (total === 0) return "Dia livre.";
	const restam = total - feitos - faltas;
	const partes = [`${total} ${total === 1 ? "atendimento" : "atendimentos"}`];
	if (restam > 0) partes.push(`${restam} ${restam === 1 ? "por fazer" : "por fazer"}`);
	else partes.push("tudo registrado");
	if (faltas > 0) partes.push(`${faltas} ${faltas === 1 ? "falta" : "faltas"}`);
	return partes.join(" · ");
}

function Marca({
	linha,
}: {
	linha: { jaConcluido: boolean; status: string; temProntuario: boolean };
}) {
	if (linha.status === "no_show") {
		return <span className="shrink-0 text-caption-sm text-muted">Faltou</span>;
	}
	if (!linha.jaConcluido) {
		return <span className="shrink-0 text-caption-sm text-muted">—</span>;
	}
	/**
	 * Feito sem prontuário é um estado real e frequente: ela marca feito na
	 * hora e escreve depois. Mostrar os dois como "feito" esconderia
	 * exatamente a pendência que precisa ser vista antes de o dia acabar.
	 */
	return (
		<span className="shrink-0 text-caption-sm font-medium text-ink">
			{linha.temProntuario ? "Feito" : "Falta anotar"}
		</span>
	);
}
