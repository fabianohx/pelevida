import { comClinica, exigirSessao } from "@pelevia/app-kit";
import type { DefinicaoDeCampo } from "@pelevia/core";
import { can } from "@pelevia/core";
import { lerDefinicoes, lerGradeDeClientes, lerPreferencia } from "@pelevia/tenancy";
import { CHAVE_DA_PREFERENCIA, limparPreferencia } from "./colunas";
import { Grade } from "./grade";

export const metadata = { title: "Clientes · Pelevia" };

/**
 * A grade.
 *
 * Os dados vão inteiros para o navegador. É deliberado: filtrar no servidor
 * daria uma ida ao banco por tecla digitada e, pior, faria a contagem de cada
 * filtro refletir a página em vez da clínica. Cinco mil linhas de resumo são
 * algumas centenas de kilobytes — menos que uma foto de antes e depois.
 */
export default async function Clientes() {
	const sessao = await exigirSessao();

	/**
	 * As definições e as linhas saem da **mesma** transação. Lidas em duas, uma
	 * clínica que arquiva um campo entre as duas leituras produziria uma coluna
	 * sem célula ou uma célula sem coluna.
	 */
	const [dados, preferencia] = await Promise.all([
		comClinica("registry.read", async (tx, ctx) => {
			const definicoes = await lerDefinicoes(tx, { podeClinico: can(ctx.role, "clinical.read") });
			return { definicoes, linhas: await lerGradeDeClientes(tx, definicoes) };
		}),
		lerPreferencia(sessao.userId, CHAVE_DA_PREFERENCIA),
	]);
	const { definicoes, linhas } = dados;

	const semSinal = linhas.every((l) => l.sinal === null);

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Clientes</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				A coluna <strong className="font-medium">Sinal</strong> é a mesma conta que monta o Radar,
				sem o teto de cinco cards. O Radar mostra o que cabe numa manhã; aqui está tudo.
			</p>

			{/*
			  O estado vazio explica, não some. Uma coluna Sinal em branco sem
			  explicação parece defeito — e o motivo real é que a varredura ainda
			  não rodou nenhuma noite nesta clínica.
			*/}
			{semSinal && linhas.length > 0 ? (
				<p className="text-caption-sm text-muted mt-sm max-w-[62ch]">
					Nenhum sinal ainda. A varredura roda de madrugada e escreve aqui na manhã seguinte.
				</p>
			) : null}

			<Grade
				linhas={linhas}
				preferencia={limparPreferencia(preferencia, definicoes)}
				definicoes={definicoes as DefinicaoDeCampo[]}
			/>
		</>
	);
}
