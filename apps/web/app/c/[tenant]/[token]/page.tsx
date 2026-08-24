import { comConvite } from "@pelevia/app-kit";
import { CONFIRMACAO, type DecisaoDeContato, estadoDoLink, RECADO } from "@pelevia/core";
import { acharLink } from "@pelevia/tenancy";
import { decidir } from "./actions";

export const metadata = { title: "Autorizar contato" };
export const dynamic = "force-dynamic";

/**
 * A página que a cliente abre.
 *
 * **É a única rota pública do produto que toca dado de clínica.** Mora fora de
 * `(app)`, então o `exigirClinica` do layout não roda; o que a protege é o
 * token de 32 bytes na URL, guardado como resumo, como senha.
 *
 * Ela existe porque consentimento não é dado que se importa nem que se assume.
 * A base que vem do Belle chega inteira sem ele — 1.365 de 1.378 clientes — e
 * não há botão honesto de "marcar todo mundo". O que há é perguntar.
 *
 * ## O que a página não mostra
 *
 * **Nada sobre a pessoa. Nem o primeiro nome.** Link é encaminhado: vai para o
 * grupo da família, para o print no trabalho, para o telefone que trocou de
 * dono. Um "Olá, Ana" conta a quem abriu que a Ana é cliente daquela clínica —
 * e clínica de estética é justamente onde isso não é trivial.
 *
 * O que ela mostra é quem está perguntando e o que muda. É o suficiente para a
 * pessoa certa reconhecer, e não é nada para a errada.
 */

type Props = { params: Promise<{ tenant: string; token: string }> };

interface Situacao {
	clinica: string | null;
	estado: ReturnType<typeof estadoDoLink>;
	decisao: DecisaoDeContato | null;
}

async function ler(tenant: string, token: string): Promise<Situacao> {
	const s = await comConvite(tenant, async (tx, clinica) => {
		const link = await acharLink(tx, token);
		return {
			clinica,
			estado: estadoDoLink(link, new Date()),
			/**
			 * Quem já tinha pedido para sair continua fora, mesmo tendo clicado em
			 * "pode me mandar": opt-out ganha, e o banco não deixa desfazê-lo. A
			 * confirmação tem que dizer o que de fato vale, e não o que o botão
			 * dizia.
			 */
			decisao: link?.saiu ? ("refused" as const) : (link?.decisao ?? null),
		};
	});

	/**
	 * `null` é clínica inexistente, suspensa, ou shard fora. Os três dizem a
	 * mesma coisa para quem está do outro lado — e distinguir contaria a quem
	 * enumera ids que aquele existiu.
	 */
	return s ?? { clinica: null, estado: "desconhecido", decisao: null };
}

export default async function Consentimento({ params }: Props) {
	const { tenant, token } = await params;
	const s = await ler(tenant, token);

	return (
		<main className="mx-auto flex min-h-screen max-w-[440px] flex-col justify-center px-lg py-section">
			<h1 className="m-0 text-display-md font-medium tracking-[-0.2px] text-ink">
				{s.clinica ?? "Pelevia"}
			</h1>

			{s.estado !== "valido" ? (
				<p className="mt-lg text-body-sm text-ink-body">
					{/*
					 * Depois de decidir, a página diz **o que** foi decidido, e não só
					 * que houve decisão. "Sua resposta foi registrada" deixa quem clicou
					 * no botão errado sem saber que clicou no botão errado.
					 */}
					{s.decisao === null ? RECADO[s.estado] : CONFIRMACAO[s.decisao]}
				</p>
			) : (
				<Pergunta clinica={s.clinica as string} tenant={tenant} token={token} />
			)}

			<p className="mt-section mb-0 text-caption-sm text-muted">
				Você pode mudar de ideia depois, respondendo <strong>sair</strong> em qualquer mensagem.
			</p>
		</main>
	);
}

function Pergunta({ clinica, tenant, token }: { clinica: string; tenant: string; token: string }) {
	return (
		<>
			<p className="mt-lg text-body-sm text-ink-body">
				A {clinica} quer poder te mandar mensagem no WhatsApp sobre seus atendimentos — lembrete de
				retorno, horário disponível, aviso de saldo.
			</p>
			{/*
			 * As duas saídas têm o mesmo peso visual.
			 *
			 * Uma página de consentimento onde o "não" é um link cinza no rodapé é
			 * uma página que colhe o número em vez da resposta — e a LGPD chama isso
			 * de consentimento viciado. O botão de recusar é botão.
			 */}
			<div className="mt-xl flex flex-col gap-sm">
				<form action={decidir}>
					<input type="hidden" name="tenant" value={tenant} />
					<input type="hidden" name="token" value={token} />
					<input type="hidden" name="decisao" value="granted" />
					<button
						type="submit"
						className="h-row-roomy w-full rounded-sm bg-primary px-xl text-body-sm font-semibold text-on-primary"
					>
						Pode me mandar
					</button>
				</form>
				<form action={decidir}>
					<input type="hidden" name="tenant" value={tenant} />
					<input type="hidden" name="token" value={token} />
					<input type="hidden" name="decisao" value="refused" />
					<button
						type="submit"
						className="h-row-roomy w-full rounded-sm border border-hairline px-xl text-body-sm text-ink"
					>
						Não quero receber
					</button>
				</form>
			</div>
		</>
	);
}
