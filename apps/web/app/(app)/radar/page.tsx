import { comClinica } from "@pelevia/app-kit";
import { dia as diaDe, emReais, TETO_DO_RADAR } from "@pelevia/core";
import { lerRadar, lerRelatorioDaNoite, lerResumoDaNoite } from "@pelevia/tenancy";
import { Card } from "./card";

export const metadata = { title: "Radar · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O Radar.
 *
 * No máximo cinco cards, e é o teto da plataforma. Vazio, ele **não diz "nada
 * por aqui"**: diz o que o piloto automático resolveu sozinho. Tela vazia sem
 * explicação faz a clínica achar que o motor parou — e a primeira reação a isso
 * é desligar o piloto.
 */
export default async function Radar() {
	const hoje = new Date();
	const { cards, resumo, relatorio } = await comClinica("radar.read", async (tx) => ({
		cards: await lerRadar(tx),
		resumo: await lerResumoDaNoite(tx, hoje),
		relatorio: await lerRelatorioDaNoite(tx),
	}));

	const total = cards.reduce((s, c) => s + c.valorEsperadoCents, 0);

	return (
		<>
			<div className="flex items-baseline gap-md">
				<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Radar</h1>
				{cards.length > 0 && (
					<span className="text-caption-sm text-muted">
						{cards.length} {cards.length === 1 ? "oportunidade" : "oportunidades"} ·{" "}
						{emReais(total)} em jogo, estimado
					</span>
				)}
			</div>

			{relatorio !== null && <Relatorio dia={relatorio.dia} corpo={relatorio.corpo} />}

			<section className="mt-xl max-w-[720px]">
				{cards.length === 0 ? (
					<Vazio resumo={resumo} dia={diaDe(hoje)} />
				) : (
					<ul className="m-0 flex list-none flex-col gap-md p-0">
						{cards.map((c) => (
							<Card
								key={c.id}
								card={{
									id: c.id,
									cliente: c.cliente,
									especie: c.especie,
									clientId: c.clientId,
									historico: c.historico,
									valorEsperadoCents: c.valorEsperadoCents,
									probabilidade: c.probabilidade,
									evidencia: c.evidencia,
									corpo: c.corpo,
									motivoDaRota: c.motivoDaRota,
								}}
							/>
						))}
					</ul>
				)}

				{/*
				  A conta do número do cabeçalho.
				 
				  "R$ 1.964,50 em jogo" é soma de valor × chance, e era o único
				  número da tela sem a conta à mostra — numa tela cuja regra é que
				  todo número mostra de onde saiu.
				*/}
				{cards.length > 0 ? (
					<p className="mt-md mb-0 text-caption-sm text-muted">
						O valor em jogo é a soma de cada valor multiplicado pela chance dele. É estimativa, não
						previsão.
					</p>
				) : null}

				{/*
				  As retidas só apareciam na tela vazia.
				 
				  Com cinco cards e três retidas, a dona via cinco e não sabia dos
				  três — e o teto existe para ela não afogar, não para esconder o
				  que ficou. O número é também o que diz se cinco é pouco.
				*/}
				{cards.length > 0 && resumo.retidas > 0 ? (
					<p className="mt-xs mb-0 text-caption-sm text-muted">
						Mais {resumo.retidas} {resumo.retidas === 1 ? "passou" : "passaram"} no guarda-corpo e{" "}
						{resumo.retidas === 1 ? "ficou" : "ficaram"} para amanhã: o Radar mostra no máximo{" "}
						{TETO_DO_RADAR} por dia.
					</p>
				) : null}
			</section>
		</>
	);
}

/**
 * O que o gestor observou.
 *
 * Fica **acima** dos cards e não numa aba: é a única coisa da tela que ninguém
 * pediu para ver, e é justamente por isso que ela precisa estar no caminho.
 * Uma observação escondida atrás de um clique é uma observação que não existe.
 *
 * O texto sai do modelo e é mostrado como texto, sem interpretação nossa. Se
 * ele estiver errado, quem lê é dona da clínica e sabe — e é por isso que a
 * data aparece junto: observação de três dias atrás sobre uma fila de hoje é
 * outra coisa.
 */
function Relatorio({ dia, corpo }: { dia: string; corpo: string }) {
	/**
	 * A primeira frase, e o resto atrás de um clique.
	 *
	 * A observação é boa e é a coisa **menos urgente** da tela: quem abre o
	 * Radar de manhã com a agenda cheia veio decidir cinco cards, não ler cinco
	 * linhas de análise. Colapsar não esconde — o raciocínio inteiro continua a
	 * um clique, inclusive as ressalvas, que são a parte que mais importa quando
	 * a base histórica é curta.
	 *
	 * `<details>` e não estado em React: funciona sem JavaScript, o leitor de
	 * tela já sabe anunciar, e o teclado já sabe abrir.
	 */
	const corte = corpo.indexOf(". ");
	const primeira = corte > 0 ? corpo.slice(0, corte + 1) : corpo;
	const resto = corte > 0 ? corpo.slice(corte + 1).trim() : "";

	return (
		<section className="mt-xl max-w-[720px] rounded-md border border-hairline bg-surface-soft px-lg py-md">
			<div className="flex items-baseline justify-between gap-md">
				<h2 className="m-0 text-caption-sm font-semibold uppercase tracking-[0.4px] text-muted">
					O que o gestor notou
				</h2>
				<span className="text-caption-sm text-muted">{dia}</span>
			</div>

			{resto === "" ? (
				<p className="mb-0 mt-sm text-body-sm text-ink-body">{primeira}</p>
			) : (
				<details className="group mt-sm">
					<summary className="cursor-pointer list-none text-body-sm text-ink-body marker:hidden">
						{primeira}{" "}
						<span className="whitespace-nowrap font-medium text-ink underline group-open:hidden">
							ler o resto
						</span>
					</summary>
					<p className="mb-0 mt-sm text-body-sm text-ink-body">{resto}</p>
				</details>
			)}
		</section>
	);
}

/**
 * O vazio que informa.
 *
 * "Nada por aqui" é a mensagem que faz a dona desligar o piloto automático na
 * segunda semana. O que ela precisa ler é o que foi feito sem ela.
 */
function Vazio({
	resumo,
	dia,
}: {
	resumo: { automaticas: number; retidas: number; bloqueadas: number; rodouEm: Date | null };
	dia: string;
}) {
	if (resumo.rodouEm === null) {
		return (
			<p className="text-body-sm text-muted">
				A varredura de {dia} ainda não rodou. Ela roda de madrugada.
			</p>
		);
	}

	const partes: string[] = [];
	if (resumo.automaticas > 0) {
		partes.push(
			`${resumo.automaticas} ${
				resumo.automaticas === 1 ? "mensagem saiu" : "mensagens saíram"
			} pelo piloto automático`,
		);
	}
	if (resumo.retidas > 0) partes.push(`${resumo.retidas} ficaram para amanhã`);
	if (resumo.bloqueadas > 0) {
		partes.push(`${resumo.bloqueadas} não passaram no guarda-corpo`);
	}

	return (
		<div>
			<p className="m-0 text-body-sm text-ink">Nada precisa de você agora.</p>
			<p className="mt-xs text-caption-sm text-muted">
				{partes.length > 0
					? `${partes.join(" · ")}.`
					: "A varredura rodou e não encontrou oportunidade hoje."}
			</p>
		</div>
	);
}
