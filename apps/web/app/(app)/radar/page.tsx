import { comClinica } from "@pelevia/app-kit";
import { dia as diaDe, emReais } from "@pelevia/core";
import { lerRadar, lerResumoDaNoite } from "@pelevia/tenancy";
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
	const { cards, resumo } = await comClinica("radar.read", async (tx) => ({
		cards: await lerRadar(tx),
		resumo: await lerResumoDaNoite(tx, hoje),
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
			</section>
		</>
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
