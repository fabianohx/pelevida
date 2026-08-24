import { comClinica } from "@pelevia/app-kit";
import { ANOS_RETENCAO_PRONTUARIO, DIAS_DE_VALIDADE } from "@pelevia/core";
import { placarDoConsentimento } from "@pelevia/tenancy";
import { Pedidos } from "./pedidos";

export const metadata = { title: "Privacidade · Pelevia" };

const TIPO: Record<string, string> = {
	access: "acesso",
	correction: "correção",
	deletion: "exclusão",
	portability: "portabilidade",
};

export default async function Privacidade() {
	const { clientes, pedidos, placar } = await comClinica("lgpd.handleRequest", async (tx) => ({
		placar: await placarDoConsentimento(tx),
		clientes: await tx
			.selectFrom("clients")
			.select(["id", "name", "anonymized_at"])
			.orderBy("name")
			.limit(200)
			.execute(),
		pedidos: await tx
			.selectFrom("data_subject_requests")
			.select(["id", "protocol", "kind", "status", "requested_at", "outcome"])
			.orderBy("requested_at", "desc")
			.limit(50)
			.execute(),
	}));

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Privacidade</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Os quatro direitos da LGPD atendidos aqui, com protocolo. A exclusão é a única que decide:
				se existe prontuário dentro da guarda de {ANOS_RETENCAO_PRONTUARIO} anos do conselho, o
				identificador é apagado e o histórico clínico continua guardado sem dono — e a tela diz qual
				dos dois aconteceu.
			</p>

			<Consentimento placar={placar} />

			<Pedidos
				clientes={clientes.map((c) => ({
					id: c.id,
					nome: c.name,
					anonimizada: c.anonymized_at !== null,
				}))}
			/>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Pedidos atendidos</h2>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className="text-left text-micro text-muted font-medium py-sm">Protocolo</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Tipo</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Quando</th>
						<th className="text-left text-micro text-muted font-medium py-sm">O que aconteceu</th>
					</tr>
				</thead>
				<tbody>
					{pedidos.map((p) => (
						<tr key={p.id} className="border-b border-hairline-soft align-top">
							<td className="py-md text-caption-sm text-ink tabular-nums whitespace-nowrap">
								{p.protocol}
							</td>
							<td className="py-md text-caption-sm text-ink-body">{TIPO[p.kind] ?? p.kind}</td>
							<td className="py-md text-caption-sm text-muted tabular-nums whitespace-nowrap">
								{new Date(p.requested_at).toLocaleDateString("pt-BR")}
							</td>
							<td className="py-md text-caption-sm text-ink-body max-w-[42ch]">{p.outcome}</td>
						</tr>
					))}
					{pedidos.length === 0 ? (
						<tr>
							<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
								Nenhum pedido ainda.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>
		</>
	);
}

/**
 * O consentimento de contato, e como consegui-lo.
 *
 * Fica aqui e não em Clientes porque a pergunta é jurídica antes de ser
 * operacional: o que a tela precisa mostrar não é "quem autorizou", é **quantos
 * ainda não**, que é o número que explica um Radar vazio numa clínica que
 * acabou de importar mil e quinhentas fichas.
 */
function Consentimento({
	placar,
}: {
	placar: {
		autorizados: number;
		semConsentimento: number;
		recusaram: number;
		aguardando: number;
		semTelefone: number;
	};
}) {
	const podeGerar = placar.semConsentimento > 0;

	return (
		<section className="mt-section max-w-[860px]">
			<h2 className="m-0 mb-xs text-display-sm font-medium text-ink">Autorização de contato</h2>
			<p className="mb-lg mt-0 max-w-[62ch] text-body-sm text-ink-body">
				Nenhuma mensagem sai para quem não autorizou — nem lembrete, nem aniversário. Sistema antigo
				não exporta essa autorização, então quem veio de importação chega sem ela. O jeito de
				conseguir é perguntar: cada cliente recebe um link próprio, válido por {DIAS_DE_VALIDADE}{" "}
				dias, e a resposta dela fica registrada com data.
			</p>

			<dl className="m-0 flex flex-wrap gap-xl">
				<Numero rotulo="Autorizaram" valor={placar.autorizados} />
				<Numero rotulo="Ainda não perguntamos" valor={placar.semConsentimento} />
				<Numero rotulo="Link enviado, sem resposta" valor={placar.aguardando} />
				<Numero rotulo="Disseram não" valor={placar.recusaram} />
				<Numero rotulo="Sem telefone" valor={placar.semTelefone} />
			</dl>

			{/*
			 * Um `POST`, e não um link: a chamada emite os links, e emitir é
			 * escrever. O arquivo baixa na mesma resposta porque o token só existe
			 * uma vez — o banco guarda o resumo, e o valor cru morre com o request.
			 */}
			<form method="post" action="/privacidade/links" className="mt-xl">
				<button
					type="submit"
					disabled={!podeGerar}
					className="h-row-roomy rounded-sm bg-primary px-xl text-body-sm font-semibold
					           text-on-primary disabled:opacity-40"
				>
					{podeGerar
						? `Gerar links para ${placar.semConsentimento}`
						: "Ninguém para perguntar agora"}
				</button>
				<p className="mb-0 mt-md max-w-[62ch] text-caption-sm text-muted">
					Baixa uma planilha com nome, telefone e o link de cada uma. O link aparece{" "}
					<strong>uma vez</strong> — depois disso o sistema guarda só o resumo dele, como senha.
					Guarde a planilha até terminar de enviar.
				</p>
			</form>
		</section>
	);
}

function Numero({ rotulo, valor }: { rotulo: string; valor: number }) {
	return (
		<div>
			<dt className="text-micro font-medium text-muted">{rotulo}</dt>
			<dd className="m-0 mt-xs text-display-sm font-medium tabular-nums text-ink">{valor}</dd>
		</div>
	);
}
