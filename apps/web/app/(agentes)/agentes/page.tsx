import Link from "next/link";
import { estadoDaOficina } from "../estado";
import { Criar } from "./criar";

export const metadata = { title: "Agentes · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * A frota da clínica.
 *
 * Cada linha diz o que aquele agente **já sabe** — acervo, exemplos, regras —,
 * e não só o nome. É a pergunta que a dona tem ao olhar a lista: qual deles
 * está pronto? Uma lista de nomes obrigaria a entrar em cada um para descobrir.
 */
export default async function Frota() {
	const { frota } = await estadoDaOficina();

	return (
		<div className="flex max-w-[880px] flex-col gap-section">
			<section className="flex flex-col gap-md">
				<p className="m-0 max-w-[620px] text-caption-sm text-muted">
					Cada agente tem o próprio material, o próprio jeito de falar e as próprias regras. Todos
					leem a Base de IA da clínica por cima disso, e nenhum deles alarga os limites da
					plataforma.
				</p>

				{frota.length === 0 ? (
					<p className="m-0 text-body-sm text-muted">Nenhum agente ainda.</p>
				) : (
					<ul className="m-0 flex list-none flex-col gap-sm p-0">
						{frota.map((a) => (
							<li key={a.id}>
								<Link
									href={`/agentes/${a.id}`}
									className="flex flex-col gap-xs rounded-md border border-hairline bg-surface-card
									           px-lg py-md no-underline transition-colors hover:border-border-strong"
								>
									<span className="flex items-baseline justify-between gap-md">
										<b className="text-body-sm font-medium text-ink">{a.nome}</b>
										<span className="flex items-center gap-sm text-caption-sm text-muted">
											{a.atendeCanal && (
												<span className="h-[8px] w-[8px] flex-none rounded-full bg-primary" />
											)}
											{estado(a)}
										</span>
									</span>
									<span className="text-caption-sm text-muted tabular-nums">
										{a.acervo} {a.acervo === 1 ? "fonte" : "fontes"} · {a.exemplos}{" "}
										{a.exemplos === 1 ? "exemplo" : "exemplos"} · {a.regras}{" "}
										{a.regras === 1 ? "regra" : "regras"}
									</span>
								</Link>
							</li>
						))}
					</ul>
				)}
			</section>

			<section className="flex flex-col gap-md">
				<h2 className="m-0 text-display-sm font-medium">Criar um agente</h2>
				<Criar />
			</section>
		</div>
	);
}

/**
 * Três estados, e não dois.
 *
 * "Ligado" sem canal não atende ninguém, e chamar isso de ligado seria a tela
 * mentindo sobre a única coisa que ela existe para responder.
 */
function estado(a: { ligado: boolean; atendeCanal: boolean }): string {
	if (a.atendeCanal) return a.ligado ? "atende no WhatsApp" : "no WhatsApp, desligado";
	return a.ligado ? "ligado, em ensaio" : "desligado";
}
