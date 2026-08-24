import { comClinica } from "@pelevia/app-kit";
import { emReais } from "@pelevia/core";
import { servicosParaRevisar } from "@pelevia/tenancy";
import Link from "next/link";
import { Baixar, Revisao, Semear } from "./passos";

export const metadata = { title: "Começar · Pelevia" };
export const dynamic = "force-dynamic";

/**
 * O começo.
 *
 * Três passos, e o terceiro é o export. Ele fica **aqui**, no primeiro dia, e
 * não escondido nas configurações: uma clínica que vê como sair no minuto em
 * que entra confia mais no que assinou — e a gente precisa dessa confiança para
 * pedir o histórico inteiro dela.
 */
export default async function Inicio() {
	const paraRevisar = await comClinica("clinic.settings", (tx) => servicosParaRevisar(tx));

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Começar</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Quatro passos. O último é como levar tudo embora — ele está aqui no primeiro dia de
				propósito.
			</p>

			{/*
			  Trazer o Belle vem antes do catálogo: quem já tem clínica rodando não
			  quer semear uma lista genérica por cima do que já é dela.
			*/}
			<section className="mt-section max-w-[720px]">
				<h2 className="text-display-sm font-medium text-ink m-0">1. Trazer o que já existe</h2>
				<p className="text-body-sm text-ink-body mt-sm">
					Se a clínica usa o Belle, dá para trazer clientes, atendimentos e vendas para cá. Quantas
					vezes quiser — quem já veio é atualizado, não duplicado.
				</p>
				<Link
					href="/inicio/importar"
					className="inline-flex items-center h-row-roomy px-xl mt-md rounded-sm border
					           border-hairline text-body-sm text-ink hover:border-border-strong
					           transition-colors"
				>
					Trazer do Belle
				</Link>
			</section>

			<section className="mt-section max-w-[720px]">
				<h2 className="text-display-sm font-medium text-ink m-0">2. O catálogo</h2>
				<p className="text-body-sm text-ink-body mt-sm">
					Uma lista de serviços comuns de estética avançada, para a clínica não começar do zero.
					Preço e intervalo entram para conferência.
				</p>
				<Semear />
			</section>

			<section className="mt-section max-w-[860px]">
				<h2 className="text-display-sm font-medium text-ink m-0">
					3. Conferir os intervalos
					{paraRevisar.length > 0 ? (
						<span className="text-caption-sm text-muted font-normal ml-md tabular-nums">
							{paraRevisar.length} para conferir
						</span>
					) : null}
				</h2>
				<p className="text-body-sm text-ink-body mt-sm max-w-[62ch]">
					O intervalo de retorno é o que o motor usa para saber quem está atrasada. Enquanto ele for
					um chute nosso, ele fica marcado — e o serviço aparece nesta lista. Confirmar tira daqui,
					mesmo sem mudar o número.
				</p>

				{paraRevisar.length === 0 ? (
					<p className="text-body-sm text-muted mt-md">
						Nada para conferir. Todo serviço tem intervalo e preço decididos pela clínica.
					</p>
				) : (
					<Revisao
						servicos={paraRevisar.map((s) => ({
							id: s.id,
							nome: s.nome,
							categoria: s.categoria,
							intervaloDias: s.intervaloDias,
							fonte: s.fonte,
							preco: (s.precoCents / 100).toFixed(2),
							precoFormatado: emReais(s.precoCents),
						}))}
					/>
				)}
			</section>

			<section className="mt-section max-w-[720px]">
				<h2 className="text-display-sm font-medium text-ink m-0">4. Levar tudo embora</h2>
				<p className="text-body-sm text-ink-body mt-sm">
					Um arquivo com <strong className="font-medium">tudo</strong>: clientes, atendimentos,
					vendas, prontuário, documentos assinados. Grátis, sem pedir para ninguém, agora. É o mesmo
					arquivo que restaura a clínica inteira em outro lugar.
				</p>
				<Baixar />
			</section>

			<p className="text-caption-sm text-muted mt-section">
				<Link href="/cadastros/servicos" className="hover:text-ink">
					Cadastro de serviços →
				</Link>
			</p>
		</>
	);
}
