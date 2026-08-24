import { comClinica, exigirClinica } from "@pelevia/app-kit";
import type { DefinicaoDeCampo, ValorDeCampo } from "@pelevia/core";
import { actionsOf, can, formatCPF, formatPhoneBR } from "@pelevia/core";
import {
	lerCadeia,
	lerDefinicoes,
	lerDocumentosDaCliente,
	lerFatosDaCliente,
	lerGradeDeClientes,
	lerValores,
} from "@pelevia/tenancy";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CamposDaCliente } from "./campos";
import { Documentos } from "./documentos";
import { Estatisticas } from "./estatisticas";
import { Prontuario } from "./prontuario";

export const metadata = { title: "Ficha da cliente · Pelevia" };

/**
 * A ficha, em quatro abas.
 *
 * A aba vem da URL e não de estado de componente: assim o link de uma aba é um
 * link, e a pessoa da recepção manda "olha o prontuário dela" no WhatsApp
 * interno sem explicar onde clicar. E cada aba carrega só o que ela mostra —
 * abrir Dados não vai buscar prontuário.
 */

type Aba = "dados" | "estatisticas" | "prontuario" | "documentos";

const ABAS: Array<{ id: Aba; rotulo: string; exigeClinico: boolean }> = [
	{ id: "dados", rotulo: "Dados", exigeClinico: false },
	{ id: "estatisticas", rotulo: "Estatísticas", exigeClinico: false },
	{ id: "prontuario", rotulo: "Prontuário", exigeClinico: true },
	{ id: "documentos", rotulo: "Documentos", exigeClinico: false },
];

export default async function Ficha({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ aba?: string }>;
}) {
	const { id } = await params;
	const { aba: pedida } = await searchParams;

	const ctx = await exigirClinica();
	/**
	 * A recepção não lê prontuário. É quem mais usa o sistema e quem menos
	 * precisa do dado clínico; dar acesso "porque é mais simples" é o caminho
	 * normal para um vazamento. A aba não aparece, e a rota também recusa.
	 */
	const podeClinico = new Set(actionsOf(ctx.role)).has("clinical.read");
	const abas = ABAS.filter((a) => !a.exigeClinico || podeClinico);

	const aba: Aba = abas.some((a) => a.id === pedida) ? (pedida as Aba) : "dados";

	const linha = (await comClinica("registry.read", (tx) => lerGradeDeClientes(tx))).find(
		(l) => l.id === id,
	);
	if (!linha) notFound();

	const podeEditar = new Set(actionsOf(ctx.role)).has("registry.write");

	return (
		<>
			<Link href="/clientes" className="text-caption-sm text-muted hover:text-ink">
				← Clientes
			</Link>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0 mt-xs">{linha.nome}</h1>

			<nav className="flex gap-lg mt-lg border-b border-hairline">
				{abas.map((a) => (
					<Link
						key={a.id}
						href={`/clientes/${id}?aba=${a.id}`}
						className={`pb-sm text-body-sm border-b-2 -mb-px transition-colors ${
							a.id === aba
								? "border-ink text-ink"
								: "border-transparent text-muted hover:text-ink-body"
						}`}
					>
						{a.rotulo}
					</Link>
				))}
			</nav>

			<div className="mt-lg">
				{aba === "dados" ? <AbaDeDados id={id} linha={linha} podeEditar={podeEditar} /> : null}
				{aba === "estatisticas" ? <AbaDeEstatisticas id={id} /> : null}
				{aba === "prontuario" ? <AbaDoProntuario id={id} /> : null}
				{aba === "documentos" ? <AbaDeDocumentos id={id} /> : null}
			</div>
		</>
	);
}

function Dados({ linha }: { linha: Awaited<ReturnType<typeof lerGradeDeClientes>>[number] }) {
	const campos = [
		{ rotulo: "Telefone", valor: formatPhoneBR(linha.telefone) },
		{ rotulo: "CPF", valor: linha.cpf ? formatCPF(linha.cpf) : "—" },
		{
			rotulo: "Contato",
			valor:
				linha.contato === "saiu"
					? "pediu para não receber mensagens"
					: linha.contato === "autorizado"
						? "autorizado"
						: "sem consentimento registrado",
		},
		{ rotulo: "Visitas", valor: String(linha.visitas) },
	];

	return (
		<dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-md max-w-[520px] m-0">
			{campos.map((c) => (
				<div key={c.rotulo} className="contents">
					<dt className="text-caption-sm text-muted">{c.rotulo}</dt>
					<dd className="text-body-sm text-ink m-0">{c.valor}</dd>
				</div>
			))}
		</dl>
	);
}

/**
 * Os dados fixos e os que a clínica inventou, na mesma aba.
 *
 * Juntos e não numa aba separada: quem abre "Dados" quer saber quem é a pessoa,
 * e uma aba "Campos personalizados" seria uma pergunta sobre a nossa
 * arquitetura, não sobre a cliente.
 */
async function AbaDeDados({
	id,
	linha,
	podeEditar,
}: {
	id: string;
	linha: Awaited<ReturnType<typeof lerGradeDeClientes>>[number];
	podeEditar: boolean;
}) {
	const { definicoes, valores } = await comClinica("registry.read", async (tx, ctx) => {
		/**
		 * Arquivados incluídos: o valor gravado neles continua na ficha. É o
		 * único lugar do produto que precisa deles, e é o motivo de arquivar
		 * existir.
		 */
		const definicoes = await lerDefinicoes(tx, {
			podeClinico: can(ctx.role, "clinical.read"),
			incluirArquivados: true,
		});
		return { definicoes, valores: await lerValores(tx, id, definicoes) };
	});

	return (
		<>
			<Dados linha={linha} />
			<CamposDaCliente
				clienteId={id}
				definicoes={definicoes as DefinicaoDeCampo[]}
				valores={valores as Record<string, ValorDeCampo>}
				podeEditar={podeEditar}
			/>
		</>
	);
}

async function AbaDeEstatisticas({ id }: { id: string }) {
	const fatos = await comClinica("registry.read", (tx) => lerFatosDaCliente(tx, id));
	if (!fatos) notFound();
	return <Estatisticas fatos={fatos} />;
}

async function AbaDoProntuario({ id }: { id: string }) {
	const registros = await comClinica("clinical.read", (tx) => lerCadeia(tx, id));
	return <Prontuario registros={registros} />;
}

async function AbaDeDocumentos({ id }: { id: string }) {
	const documentos = await comClinica("registry.read", (tx) => lerDocumentosDaCliente(tx, id));
	return <Documentos documentos={documentos} />;
}
