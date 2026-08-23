import { hora, MODELOS, modeloParaCategoria } from "@pelevia/core";
import { lerDiaDaProfissional, lerParaConcluir } from "@pelevia/tenancy";
import Link from "next/link";
import { notFound } from "next/navigation";
import { comoProfissional } from "../../../../lib/pro";
import { Acoes, Prontuario } from "./formulario";

export const dynamic = "force-dynamic";

/**
 * Um atendimento: quem, o quê, e os dois botões.
 *
 * A busca passa pelo dia inteiro em vez de por id direto porque
 * `lerDiaDaProfissional` já filtra por profissional — um id de outra colega
 * simplesmente não aparece, e "não aparece" é uma defesa melhor que "não tem
 * permissão", que depende de alguém ter escrito a checagem.
 */
export default async function Atendimento({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;

	const linha = await comoProfissional(async (tx, ctx) => {
		const ag = await lerParaConcluir(tx, id, ctx.professionalId);
		if (!ag) return null;

		const inicio = new Date(ag.startsAt);
		inicio.setUTCHours(0, 0, 0, 0);
		const fim = new Date(inicio);
		fim.setUTCDate(fim.getUTCDate() + 2);

		const dia = await lerDiaDaProfissional(tx, ctx.professionalId, inicio, fim);
		return dia.find((l) => l.id === id) ?? null;
	});

	if (!linha) notFound();

	const modelo = modeloParaCategoria(linha.categoria);

	return (
		<main className="mx-auto max-w-[560px] px-lg pb-section pt-xl">
			<Link href="/hoje" className="text-caption-sm text-muted no-underline">
				← Hoje
			</Link>

			<header className="mb-lg mt-md">
				<h1 className="m-0 text-display-lg font-semibold tracking-[-0.3px]">{linha.cliente}</h1>
				<p className="mt-xs text-caption-sm text-muted">
					{hora(linha.startsAt)} · {linha.servico}
				</p>
			</header>

			<section className="mb-xl">
				<Acoes appointmentId={linha.id} concluido={linha.jaConcluido} />
			</section>

			<section>
				<h2 className="mb-md mt-0 text-display-sm font-medium">Anotação</h2>
				{linha.temProntuario ? (
					/**
					 * Prontuário é somente inserção: corrigir cria linha nova, e esse
					 * caminho é do sistema principal, onde há tela para ler a cadeia
					 * inteira. Aqui, mostrar um formulário de novo convidaria a
					 * escrever duas anotações para o mesmo atendimento.
					 */
					<p className="m-0 text-body-sm text-muted">
						Anotação já registrada. Correções são feitas no sistema, onde o histórico aparece
						inteiro.
					</p>
				) : (
					<Prontuario
						appointmentId={linha.id}
						categoria={linha.categoria}
						campos={MODELOS[modelo]}
					/>
				)}
			</section>
		</main>
	);
}
