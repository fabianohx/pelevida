import { comClinica, exigirClinica } from "@pelevia/app-kit";
import { ultimaImportacao } from "@pelevia/tenancy";
import Link from "next/link";
import { FormularioDeImportacao } from "./formulario";

export const metadata = { title: "Trazer do Belle · Pelevia" };

export default async function Importar() {
	await exigirClinica();
	const ultima = await comClinica("registry.read", (tx) => ultimaImportacao(tx));

	return (
		<>
			<Link href="/inicio" className="text-caption-sm text-muted hover:text-ink transition-colors">
				← Começar
			</Link>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0 mt-xs">Trazer do Belle</h1>
			<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
				Escolha o que trazer e dê play. Quem já veio antes é atualizado; quem não veio é criado. Dá
				para rodar quantas vezes quiser enquanto a clínica ainda opera nos dois sistemas.
			</p>

			{/*
			  A ausência de chave de API não é um "ainda não implementamos": o
			  fornecedor não tem o endpoint. Dizer isso aqui evita a clínica procurar
			  o campo, e evita a pergunta chegar ao suporte.
			*/}
			<div className="border border-hairline-soft rounded-md p-base mt-lg max-w-[620px]">
				<p className="text-caption-sm text-ink-body m-0">
					<strong className="font-medium text-ink">Por que não pedimos uma chave de API.</strong> O
					Belle não tem uma que sirva para isto. As integrações dele são todas de entrada — recebem
					lead do Facebook, do RD Station, do Markkit — e nenhuma devolve cliente, agenda ou venda.
					O que sai de lá é Excel, pela tela do próprio Belle.
				</p>
			</div>

			{/*
			  Quando foi a última vez. Sem isso a clínica não tem como saber se o
			  colega já trouxe hoje, e traz de novo por garantia — o que funciona,
			  mas é meia hora de espera à toa.
			*/}
			{ultima ? (
				<p className="text-caption-sm text-muted mt-lg">
					Última vez:{" "}
					<strong className="font-medium text-ink-body">
						{ultima.quando.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
					</strong>
					{ultima.desfecho === "failed" ? " — falhou" : null}
				</p>
			) : null}

			<FormularioDeImportacao />
		</>
	);
}
