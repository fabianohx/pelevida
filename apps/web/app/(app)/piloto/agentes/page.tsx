import { comClinica } from "@pelevia/app-kit";
import { CAPABILITIES, TETO_DO_RADAR, TODAS_AS_CAPACIDADES } from "@pelevia/core";
import { type AgenteNaTela, lerAgentes } from "@pelevia/tenancy";
import { Formulario } from "./formulario";

export const metadata = { title: "Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * Os agentes da clínica, na tela onde o pedido nasceu.
 *
 * Os embutidos aparecem **somente leitura**, com o que fazem e o que não podem
 * fazer em português. Escondê-los faria a clínica achar que o motor é mágica; e
 * mágica é o que ninguém confia nem corrige.
 */
export default async function Agentes() {
	const agentes = await comClinica("agents.read", (tx) => lerAgentes(tx));

	const embutidos = agentes.filter((a) => a.proveniencia === "builtin");
	const daClinica = agentes.filter((a) => a.proveniencia === "tenant");

	const capacidades = TODAS_AS_CAPACIDADES.map((c) => ({
		nome: c,
		descricao: CAPABILITIES[c].descricao,
		concedivel: CAPABILITIES[c].tenantGrantable,
		porqueNao: "porqueNao" in CAPABILITIES[c] ? (CAPABILITIES[c].porqueNao as string) : null,
	}));

	return (
		<>
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Agentes</h1>

			{/*
			 * O teto está escrito aqui, e não numa ajuda: é onde a clínica lê antes
			 * de criar o terceiro agente. Cinco por dia é do sistema, não de cada
			 * agente — quatro agentes com teto próprio dariam vinte cards.
			 */}
			<p className="mt-xs max-w-[620px] text-caption-sm text-muted">
				Todo agente soma ao prompt-mestre da base; nenhum o substitui. Criar agentes não aumenta o
				Radar: são {TETO_DO_RADAR} cartões por dia no total, do sistema inteiro.
			</p>

			<section className="mt-section max-w-[860px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Da plataforma</h2>
				<p className="mb-md text-caption-sm text-muted">
					Estes vêm prontos, são versionados por nós e não podem ser editados.
				</p>
				<ul className="m-0 flex list-none flex-col gap-sm p-0">
					{embutidos.map((a) => (
						<Embutido key={a.id} agente={a} />
					))}
					{embutidos.length === 0 && (
						<li className="text-body-sm text-muted">Nenhum agente da plataforma ativo.</li>
					)}
				</ul>
			</section>

			<section className="mt-section max-w-[860px]">
				<h2 className="mb-md mt-0 text-display-sm font-medium">Seus agentes</h2>
				{daClinica.length === 0 ? (
					<p className="mb-lg text-body-sm text-muted">Você ainda não criou nenhum.</p>
				) : (
					<ul className="m-0 mb-lg flex list-none flex-col gap-md p-0">
						{daClinica.map((a) => (
							<li key={a.id}>
								<Formulario
									capacidades={capacidades}
									agente={{
										id: a.id,
										nome: a.nome,
										prompt: a.prompt,
										ligado: a.ligado,
										capacidades: a.capacidades,
									}}
								/>
							</li>
						))}
					</ul>
				)}

				<h3 className="mb-md mt-0 text-body-sm font-medium">Criar um agente</h3>
				<Formulario capacidades={capacidades} />
			</section>
		</>
	);
}

/**
 * O agente embutido, em português.
 *
 * Diz o que faz **e o que não pode fazer**. A segunda metade é a que responde a
 * pergunta que a clínica realmente tem quando vê um robô mexendo na agenda
 * dela.
 */
function Embutido({ agente }: { agente: AgenteNaTela }) {
	const naoPode = TODAS_AS_CAPACIDADES.filter(
		(c) => !CAPABILITIES[c].tenantGrantable && !agente.capacidades.includes(c),
	);

	return (
		<li className="rounded-md border border-hairline bg-surface-card px-lg py-md">
			<div className="flex items-baseline justify-between gap-md">
				<span className="text-body-sm font-medium text-ink">{agente.nome}</span>
				<span className="text-caption-sm text-muted">{agente.ligado ? "Ligado" : "Desligado"}</span>
			</div>
			<p className="mt-xs mb-xs text-caption-sm text-muted">
				Pode: {agente.capacidades.map((c) => CAPABILITIES[c].descricao).join(", ") || "nada"}.
			</p>
			<p className="m-0 text-caption-sm text-muted">
				Não pode: {naoPode.map((c) => CAPABILITIES[c].descricao.toLowerCase()).join(", ")}.
			</p>
		</li>
	);
}
