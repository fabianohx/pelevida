import { comClinica } from "@pelevia/app-kit";
import { dia as diaDe, TETO_DO_RADAR } from "@pelevia/core";
import { lerRadar, lerRelatorioDaNoite, lerResumoDaNoite } from "@pelevia/tenancy";
import { Card } from "./card";
import { Manchete } from "./manchete";

export const metadata = { title: "Radar · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O Radar.
 *
 * No máximo cinco cards, e é o teto da plataforma. Vazio, ele **não diz "nada
 * por aqui"**: diz o que o piloto automático resolveu sozinho. Tela vazia sem
 * explicação faz a clínica achar que o motor parou — e a primeira reação a isso
 * é desligar o piloto.
 *
 * A ordem da tela é a ordem da leitura: **quanto está em jogo**, **de onde
 * saiu**, e só então os cards. Antes o número em jogo era um treze-pixels cinza
 * ao lado do título e os sete cards tinham peso idêntico — a tela não tinha
 * primeiro plano.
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
		<div className="max-w-[880px]">
			<h1 className="m-0 text-display-xl font-semibold tracking-[-0.4px]">Radar</h1>

			{cards.length === 0 ? (
				<section className="mt-xl">
					<Vazio resumo={resumo} dia={diaDe(hoje)} />
				</section>
			) : (
				<>
					<Manchete
						quantos={cards.length}
						totalCents={total}
						noite={resumo}
						relatorio={relatorio}
					/>

					<ul className="m-0 mt-lg flex list-none flex-col gap-md p-0">
						{cards.map((c, i) => (
							<Card
								key={c.id}
								ordem={i}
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

					{/*
					  A conta do número da manchete.

					  "R$ 873,96 em jogo" é soma de valor × chance, e era o único número
					  da tela sem a conta à mostra — numa tela cuja regra é que todo
					  número mostra de onde saiu.
					*/}
					<p className="mt-lg mb-0 text-caption-sm text-muted">
						O valor em jogo é a soma de cada valor multiplicado pela chance dele. É estimativa, não
						previsão.
					</p>

					{/*
					  As retidas só apareciam na tela vazia.

					  Com cinco cards e três retidas, a dona via cinco e não sabia dos
					  três — e o teto existe para ela não afogar, não para esconder o
					  que ficou.
					*/}
					{resumo.retidas > 0 ? (
						<p className="mt-xs mb-0 text-caption-sm text-muted">
							Mais {resumo.retidas} {resumo.retidas === 1 ? "passou" : "passaram"} no guarda-corpo e{" "}
							{resumo.retidas === 1 ? "ficou" : "ficaram"} para amanhã: o Radar mostra no máximo{" "}
							{TETO_DO_RADAR} por dia.
						</p>
					) : null}
				</>
			)}
		</div>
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
