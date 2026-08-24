import { exigirClinica } from "@pelevia/app-kit";
import Link from "next/link";

export const metadata = { title: "Cadastros · Pelevia" };

export default async function Cadastros() {
	await exigirClinica();

	const areas = [
		{ href: "/cadastros/clientes", titulo: "Clientes", nota: "Quem a clínica atende" },
		{
			href: "/cadastros/servicos",
			titulo: "Serviços",
			nota: "Duração, preço, ciclo de retorno e privacidade",
		},
		{
			href: "/cadastros/campos",
			titulo: "Campos da cliente",
			nota: "O que a clínica quer saber além do cadastro básico",
		},
	];

	return (
		<>
			<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Cadastros</h1>
			<div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-base mt-lg max-w-[720px]">
				{areas.map((a) => (
					<Link
						key={a.href}
						href={a.href}
						className="border border-hairline-soft rounded-md p-lg hover:shadow-card transition-shadow"
					>
						<span className="block text-title font-medium text-ink">{a.titulo}</span>
						<span className="block text-caption-sm text-muted mt-xs">{a.nota}</span>
					</Link>
				))}
			</div>
		</>
	);
}
