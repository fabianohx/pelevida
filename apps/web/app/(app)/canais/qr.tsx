"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { olharPareamento, type Pareamento } from "./actions";

/**
 * O QR Code, enquanto ninguém o escaneou.
 *
 * A tela pergunta ao servidor a cada três segundos porque o código **muda**: o
 * WhatsApp o troca a cada vinte segundos, e quem gera é outro processo
 * (`tools/qr-worker`). Não existe caminho do processo até o navegador; então o
 * navegador pergunta.
 *
 * O que chega é a imagem já desenhada, nunca o código.
 */

const A_CADA_MS = 3_000;

const PASSOS = [
	"Abra o WhatsApp no celular deste número",
	"Toque em Aparelhos conectados",
	"Toque em Conectar um aparelho e aponte a câmera para o código",
];

export function LerOQr({ canalId, telefone }: { canalId: string; telefone: string }) {
	const router = useRouter();
	const [p, setP] = useState<Pareamento | null>(null);
	const [falhou, setFalhou] = useState(false);

	useEffect(() => {
		let vivo = true;
		let agendado: ReturnType<typeof setTimeout> | undefined;

		async function bater(): Promise<void> {
			try {
				const r = await olharPareamento(canalId);
				if (!vivo) return;
				setP(r);

				/**
				 * Conectou: para de perguntar e recarrega a página, para a tabela de
				 * cima mostrar o estado novo. Continuar batendo seria uma consulta a
				 * cada três segundos, para sempre, contra um canal que já está de pé.
				 */
				if (r?.estado === "connected") {
					router.refresh();
					return;
				}
			} catch {
				/** Sessão expirada ou rede fora. Parar é melhor que insistir em silêncio. */
				if (vivo) setFalhou(true);
				return;
			}
			agendado = setTimeout(bater, A_CADA_MS);
		}

		void bater();
		return () => {
			vivo = false;
			if (agendado) clearTimeout(agendado);
		};
	}, [canalId, router]);

	if (falhou) {
		return (
			<Painel telefone={telefone}>
				<p className="text-caption-sm text-error m-0">
					Perdi contato com o servidor. Recarregue a página.
				</p>
			</Painel>
		);
	}

	if (p?.estado === "connected") {
		return (
			<Painel telefone={telefone}>
				<p className="text-caption-sm text-ink m-0">Conectado.</p>
			</Painel>
		);
	}

	return (
		<Painel telefone={telefone}>
			{p?.imagem ? (
				<>
					{/*
					  `<img>` e não `next/image`: é um PNG embutido, gerado neste request
					  e trocado a cada vinte segundos. Não há URL para o otimizador
					  buscar nem cache que se pague.
					*/}
					{/* biome-ignore lint/performance/noImgElement: PNG embutido, sem URL para otimizar */}
					<img
						src={p.imagem}
						alt="Código QR para conectar o WhatsApp"
						width={240}
						height={240}
						className="block rounded-sm"
					/>
					{/*
					  Numerado porque é sequência de verdade: quem nunca fez isso
					  precisa saber que "Aparelhos conectados" vem antes. Três linhas
					  soltas parecem três opções.
					*/}
					<ol className="mt-base mb-0 flex list-none flex-col gap-xs p-0">
						{PASSOS.map((passo, i) => (
							<li key={passo} className="flex gap-sm text-caption-sm text-ink-body">
								<span className="text-muted tabular-nums">{i + 1}.</span>
								{passo}
							</li>
						))}
					</ol>
				</>
			) : (
				<p className="text-caption-sm text-ink-body max-w-[38ch] m-0">
					Esperando o código. Quem o gera é o processo do WhatsApp — se nada aparecer, é porque ele
					não está no ar.
				</p>
			)}

			{p?.detalhe ? <p className="text-micro text-muted mt-sm mb-0">{p.detalhe}</p> : null}
		</Painel>
	);
}

function Painel({ telefone, children }: { telefone: string; children: ReactNode }) {
	return (
		<div className="border border-hairline rounded-md p-lg max-w-[520px]">
			<h3 className="text-title font-medium text-ink m-0">Escaneie para conectar {telefone}</h3>
			<div className="mt-base">{children}</div>
		</div>
	);
}
