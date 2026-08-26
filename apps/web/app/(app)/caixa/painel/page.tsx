import { comClinica } from "@pelevia/app-kit";
import {
	type Agrupamento,
	CATALOGO,
	doCatalogo,
	emReais,
	type Janela,
	limparPainel,
	PAINEL_PADRAO,
	type WidgetNoPainel,
} from "@pelevia/core";
import {
	atendimentosPorBalde,
	lerPainel,
	porFormaDePagamento,
	receitaPorBalde,
	receitaPorProfissional,
	receitaPorServico,
} from "@pelevia/tenancy";
import { Barras, BarrasHorizontais } from "@pelevia/ui";
import Link from "next/link";
import { Montar } from "./montar";

export const metadata = { title: "Painel · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O painel.
 *
 * Catálogo fixo, escolha da clínica. A dona monta o que a clínica acompanha, e
 * todo mundo vê o mesmo número na segunda de manhã — por isso o painel é por
 * clínica, e não por pessoa como a grade de clientes.
 *
 * **O dia primeiro.** Quem abre o sistema de manhã quer saber sobre hoje; o
 * trimestre é uma decisão, e decisão tem hora marcada.
 */

const DIAS: Record<Janela, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };

function janelaDe(j: Janela): { inicio: Date; fim: Date } {
	const fim = new Date();
	const inicio = new Date(fim.getTime() - DIAS[j] * 24 * 60 * 60 * 1000);
	return { inicio, fim };
}

export default async function Painel() {
	const guardado = await comClinica("finance.read", (tx) => lerPainel(tx));
	const widgets = guardado.length > 0 ? limparPainel(guardado) : PAINEL_PADRAO;

	return (
		<>
			{/*
			  O controle de montagem sobe para a linha do título.

			  Ele ocupava uma faixa própria entre o texto e os gráficos, e empurrava
			  o primeiro número para baixo da dobra. Montar o painel é o que se faz
			  uma vez por mês; ver o número é o que se faz todo dia — quem manda no
			  espaço é a segunda coisa.
			*/}
			<div className="flex flex-wrap items-center justify-between gap-md">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Painel</h1>
				<div className="flex items-center gap-lg">
					<Montar escolhidos={widgets} catalogo={[...CATALOGO]} />
					<Link href="/caixa" className="text-caption-sm text-muted hover:text-ink">
						Caixa do dia →
					</Link>
				</div>
			</div>
			<p className="text-body-sm text-ink-body mt-sm mb-0 max-w-[62ch]">
				Os gráficos são fixos: a clínica escolhe quais ver e em que ordem, nunca o que eles somam. O
				que é receita, o que é venda cancelada e o que é taxa de cartão já está decidido no sistema
				— e é o mesmo número do fechamento do caixa.
			</p>

			<div className="grid grid-cols-[repeat(auto-fit,minmax(380px,1fr))] gap-lg mt-lg">
				{widgets.map((w) => (
					<Widget key={w.id} w={w} />
				))}
			</div>

			{widgets.length === 0 ? (
				<p className="text-body-sm text-muted mt-lg">Painel vazio. Escolha um gráfico acima.</p>
			) : null}
		</>
	);
}

async function Widget({ w }: { w: WidgetNoPainel }) {
	const item = doCatalogo(w.id);
	if (!item) return null;

	const { inicio, fim } = janelaDe(w.janela);

	if (item.feitio === "barras") {
		const pontos = await comClinica("finance.read", (tx) =>
			w.id === "receita"
				? receitaPorBalde(tx, inicio, fim, w.agrupamento as Agrupamento)
				: atendimentosPorBalde(tx, inicio, fim, w.agrupamento as Agrupamento),
		);

		const total = pontos.reduce((a, p) => a + p.valor, 0);
		const dinheiro = w.id === "receita";

		return (
			<Barras
				titulo={item.titulo}
				total={dinheiro ? emReais(total) : String(total)}
				nota={item.nota}
				rotulos={pontos.map((p) => p.rotulo)}
				/*
				  Uma série. O componente aceita várias e empilha, mas nenhum
				  gráfico do catálogo mistura duas medidas de escala diferente —
				  isso seria eixo duplo com outro nome.
				*/
				series={[{ chave: w.id, rotulo: item.titulo, valores: pontos.map((p) => p.valor) }]}
				formatar={dinheiro ? emReais : (v) => String(Math.round(v))}
			/>
		);
	}

	const fatias = await comClinica("finance.read", async (tx) => {
		if (w.id === "servicos") {
			return (await receitaPorServico(tx, inicio, fim)).map((s) => ({
				chave: s.descricao,
				rotulo: s.descricao,
				valor: s.liquidoCents,
			}));
		}
		if (w.id === "profissionais") return receitaPorProfissional(tx, inicio, fim);
		return porFormaDePagamento(tx, inicio, fim);
	});

	return (
		<BarrasHorizontais
			titulo={item.titulo}
			total={emReais(fatias.reduce((a, f) => a + f.valor, 0))}
			nota={item.nota}
			fatias={fatias}
			formatar={emReais}
		/>
	);
}
