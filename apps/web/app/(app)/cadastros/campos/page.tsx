import { comClinica } from "@pelevia/app-kit";
import { can } from "@pelevia/core";
import { lerDefinicoes } from "@pelevia/tenancy";
import { FormularioCampo } from "./formulario";
import { LinhaDeCampo } from "./linha";

export const metadata = { title: "Campos da cliente · Pelevia" };

/**
 * Onde a clínica decide o que mais quer saber de cada cliente.
 *
 * A lista inclui os arquivados, e é de propósito: um campo arquivado continua
 * valendo — o valor está nas fichas e aparece nelas. Escondê-lo aqui faria a
 * clínica achar que sumiu, e a próxima coisa que ela tentaria seria recriar a
 * mesma chave, que o banco recusa.
 */
export default async function CamposDaCliente({
	searchParams,
}: {
	searchParams: Promise<{ editar?: string }>;
}) {
	const { editar } = await searchParams;

	const { definicoes, podeClinico } = await comClinica("registry.read", async (tx, ctx) => {
		const podeClinico = can(ctx.role, "clinical.read");
		return {
			podeClinico,
			definicoes: await lerDefinicoes(tx, { podeClinico, incluirArquivados: true }),
		};
	});

	const emEdicao = definicoes.find((d) => d.id === editar) ?? null;

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Campos da cliente</h1>
				<span className="text-caption-sm text-muted ml-auto tabular-nums">
					{definicoes.length} {definicoes.length === 1 ? "campo" : "campos"}
				</span>
			</div>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				O que a clínica quer saber além de nome, telefone e CPF. Cada campo vira uma pergunta na
				ficha e uma coluna que dá para filtrar na lista de clientes.
			</p>
			{/*
			  A frase precisa estar na tela e não só na documentação: a suspeita
			  natural de quem cadastra "alergias" é que aquilo vai virar assunto de
			  mensagem automática. Não vai, e dizer isso aqui é mais barato que
			  responder depois.
			*/}
			<p className="text-caption-sm text-muted mt-sm max-w-[62ch]">
				Um campo só entra nas mensagens automáticas se você marcar{" "}
				<strong className="font-medium">os agentes podem usar</strong>. Mesmo marcado, valor que
				cite tratamento sensível é retirado antes de a mensagem ser escrita, e campo clínico nunca
				vai.
			</p>

			<div className="grid grid-cols-[minmax(0,1fr)_360px] gap-section mt-lg items-start">
				<table className="w-full border-collapse">
					<thead>
						<tr className="border-b border-hairline">
							<th className="text-left text-micro text-muted font-medium py-sm">Campo</th>
							<th className="text-left text-micro text-muted font-medium py-sm">Tipo</th>
							<th className="text-left text-micro text-muted font-medium py-sm">Quem vê</th>
							<th className="text-left text-micro text-muted font-medium py-sm">Situação</th>
							<th className="text-left text-micro text-muted font-medium py-sm" />
						</tr>
					</thead>
					<tbody>
						{definicoes.map((d) => (
							<LinhaDeCampo
								key={d.id}
								campo={{
									id: d.id,
									rotulo: d.rotulo,
									tipo: d.tipo,
									opcoes: d.opcoes,
									obrigatorio: d.obrigatorio,
									clinico: d.clinico,
									visivelParaAgente: d.visivelParaAgente,
									arquivado: d.arquivadoEm !== null,
								}}
							/>
						))}
						{definicoes.length === 0 ? (
							<tr>
								<td colSpan={5} className="h-row-roomy text-body-sm text-muted">
									Nenhum campo ainda. Crie o primeiro ao lado — tipo de pele, como conheceu a
									clínica, quem indicou.
								</td>
							</tr>
						) : null}
					</tbody>
				</table>

				{/*
				  `key` na definição em edição força o formulário a remontar ao trocar
				  de linha. Sem isso o React reaproveita os inputs e o segundo "Editar"
				  abre com o texto do primeiro.
				*/}
				<FormularioCampo
					key={emEdicao?.id ?? "novo"}
					definicao={
						emEdicao
							? {
									id: emEdicao.id,
									rotulo: emEdicao.rotulo,
									tipo: emEdicao.tipo,
									opcoes: emEdicao.opcoes.join("\n"),
									obrigatorio: emEdicao.obrigatorio,
									clinico: emEdicao.clinico,
									visivelParaAgente: emEdicao.visivelParaAgente,
									posicao: emEdicao.posicao,
								}
							: null
					}
					podeClinico={podeClinico}
				/>
			</div>
		</>
	);
}
