import type { ReactNode } from "react";

/**
 * Página de conferência do porte de tokens.
 *
 * Cada valor aqui sai de uma utilitária do Tailwind, nunca de um hex escrito
 * à mão — é o que torna a página uma prova e não uma ilustração. Compare lado
 * a lado com o design system publicado; a diferença é bug.
 *
 * Só token. Componente é a Task 4 em diante, e a regra é token primeiro.
 */

export const metadata = { title: "Tokens · Pelevia" };

function Bloco({
	n,
	titulo,
	regra,
	children,
}: {
	n: string;
	titulo: string;
	regra: string;
	children: ReactNode;
}) {
	return (
		<section className="border-t border-hairline-soft pt-lg pb-section">
			<div className="flex items-baseline gap-md mb-lg">
				<span className="text-badge text-muted-soft tabular-nums">{n}</span>
				<h2 className="text-display-lg font-semibold tracking-[-0.3px] m-0">{titulo}</h2>
				<span className="text-caption-sm text-muted ml-auto text-right">{regra}</span>
			</div>
			{children}
		</section>
	);
}

function Cor({
	nome,
	hex,
	uso,
	classe,
	escuro,
}: {
	nome: string;
	hex: string;
	uso: string;
	classe: string;
	escuro?: string;
}) {
	return (
		<div>
			<div
				className={`${classe} h-xxl rounded-sm flex items-center justify-center border border-hairline-soft`}
			>
				{escuro ? <b className="text-on-dark text-caption-sm font-semibold">{escuro}</b> : null}
			</div>
			<div className="mt-sm flex flex-col gap-xxs">
				<span className="text-micro text-ink font-medium">{nome}</span>
				<span className="text-micro text-muted-soft tabular-nums">{hex}</span>
				<span className="text-micro text-muted">{uso}</span>
			</div>
		</div>
	);
}

const grade = "grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-base";

export default function Tokens() {
	return (
		<main className="max-w-[980px] mx-auto px-lg py-section">
			<header className="pb-section">
				<h1 className="text-display-xl font-semibold tracking-[-0.4px] m-0">Tokens em Tailwind</h1>
				<p className="text-body-sm text-ink-body mt-md max-w-[62ch]">
					Porte de <code className="text-caption-sm text-muted">core.css</code> para{" "}
					<code className="text-caption-sm text-muted">@theme</code>. Tudo abaixo é utilitária do
					Tailwind resolvendo um token — nenhum valor está escrito na página.
				</p>
			</header>

			<Bloco n="01" titulo="Cor" regra="Uma voltagem, o resto é neutro">
				<h3 className="text-title font-medium text-ink mb-md">Voltagem</h3>
				<div className={grade}>
					<Cor
						nome="--color-primary"
						hex="#ff385c"
						uso="CTA, seleção, orbe"
						classe="bg-primary"
						escuro="Rausch"
					/>
					<Cor
						nome="--color-primary-active"
						hex="#e00b41"
						uso="hover e press"
						classe="bg-primary-active"
						escuro="Pressionado"
					/>
					<Cor
						nome="--color-primary-disabled"
						hex="#ffd1da"
						uso="botão desabilitado"
						classe="bg-primary-disabled"
					/>
					<Cor
						nome="--color-error"
						hex="#c13515"
						uso="texto de erro, falta"
						classe="bg-error"
						escuro="Erro"
					/>
					<Cor
						nome="--color-error-hover"
						hex="#b32505"
						uso="hover do erro"
						classe="bg-error-hover"
						escuro="Erro hover"
					/>
					<Cor nome="--color-luxe" hex="#460479" uso="faixa Luxe" classe="bg-luxe" escuro="Luxe" />
					<Cor nome="--color-plus" hex="#92174d" uso="faixa Plus" classe="bg-plus" escuro="Plus" />
				</div>

				<h3 className="text-title font-medium text-ink mt-xl mb-md">Tinta</h3>
				<div className={grade}>
					<Cor
						nome="--color-ink"
						hex="#222222"
						uso="título, dado, botão secundário"
						classe="bg-ink"
						escuro="16,1:1"
					/>
					<Cor
						nome="--color-ink-body"
						hex="#3f3f3f"
						uso="texto corrido"
						classe="bg-ink-body"
						escuro="10,4:1"
					/>
					<Cor
						nome="--color-muted"
						hex="#6a6a6a"
						uso="rótulo, coluna apagada"
						classe="bg-muted"
						escuro="5,3:1"
					/>
					<Cor
						nome="--color-muted-soft"
						hex="#929292"
						uso="placeholder, ícone inerte"
						classe="bg-muted-soft"
						escuro="3,0:1"
					/>
				</div>
				<p className="text-caption-sm text-muted mt-md max-w-[62ch]">
					<code>--body</code> do <code>core.css</code> chama-se <code>ink-body</code> aqui:{" "}
					<code>--color-body</code> colidiria com <code>--text-body</code> na utilitária{" "}
					<code>text-body</code>. É o único nome que muda no porte.
				</p>

				<h3 className="text-title font-medium text-ink mt-xl mb-md">Superfície e fio</h3>
				<div className={grade}>
					<Cor nome="--color-canvas" hex="#ffffff" uso="fundo de tudo" classe="bg-canvas" />
					<Cor
						nome="--color-surface-soft"
						hex="#f7f7f7"
						uso="hover de linha, campo inerte"
						classe="bg-surface-soft"
					/>
					<Cor
						nome="--color-surface-strong"
						hex="#f2f2f2"
						uso="menu ativo, contador"
						classe="bg-surface-strong"
					/>
					<Cor
						nome="--color-hairline-soft"
						hex="#ebebeb"
						uso="linha de tabela, borda de cartão"
						classe="bg-hairline-soft"
					/>
					<Cor
						nome="--color-hairline"
						hex="#dddddd"
						uso="borda de campo e de busca"
						classe="bg-hairline"
					/>
					<Cor
						nome="--color-border-strong"
						hex="#c1c1c1"
						uso="hover de campo, totalizador"
						classe="bg-border-strong"
					/>
					<Cor
						nome="--color-legal-link"
						hex="#428bff"
						uso="link de texto legal"
						classe="bg-legal-link"
						escuro="Legal"
					/>
					<Cor
						nome="--color-scrim"
						hex="#000000"
						uso="véu de modal"
						classe="bg-scrim"
						escuro="Scrim"
					/>
				</div>

				<h3 className="text-title font-medium text-ink mt-xl mb-md">Gráfico</h3>
				<div className={grade}>
					<Cor
						nome="--color-chart-1"
						hex="#ff385c"
						uso="Rausch lidera"
						classe="bg-chart-1"
						escuro="1"
					/>
					<Cor nome="--color-chart-2" hex="#2b6fd4" uso="azul" classe="bg-chart-2" escuro="2" />
					<Cor nome="--color-chart-3" hex="#00a396" uso="teal" classe="bg-chart-3" escuro="3" />
					<Cor nome="--color-chart-4" hex="#b57b00" uso="âmbar" classe="bg-chart-4" escuro="4" />
					<Cor nome="--color-chart-5" hex="#8b3fd4" uso="roxo" classe="bg-chart-5" escuro="5" />
					<Cor nome="--color-grid" hex="#f0f0f0" uso="grade do gráfico" classe="bg-grid" />
					<Cor nome="--color-axis" hex="#dddddd" uso="eixo" classe="bg-axis" />
				</div>
				<p className="text-caption-sm text-muted mt-md max-w-[62ch]">
					Ordem fixa, nunca ciclada. Uma sexta série vira “Outros” ou vira small multiples.
				</p>
			</Bloco>

			<Bloco n="02" titulo="Tipografia" regra="Pesos modestos, não 700 por reflexo">
				<div className="flex flex-col gap-md">
					{[
						["text-rating", "64px", "text-rating"],
						["text-display-xl", "28px", "text-display-xl"],
						["text-display-lg", "22px", "text-display-lg"],
						["text-display-md", "21px", "text-display-md"],
						["text-display-sm", "20px", "text-display-sm"],
						["text-title", "16px", "text-title"],
						["text-body", "16px", "text-body"],
						["text-body-sm", "14px", "text-body-sm"],
						["text-caption", "14px", "text-caption"],
						["text-caption-sm", "13px", "text-caption-sm"],
						["text-micro", "12px", "text-micro"],
						["text-badge", "11px", "text-badge"],
						["text-tag", "8px", "text-tag"],
					].map(([nome, px, classe]) => (
						<div
							key={nome}
							className="flex items-baseline gap-base border-b border-hairline-soft pb-md"
						>
							<span className={`${classe} text-ink font-medium leading-tight`}>Pelevia</span>
							<span className="text-micro text-muted-soft tabular-nums ml-auto">{px}</span>
							<span className="text-micro text-muted w-[132px] text-right">{nome}</span>
						</div>
					))}
				</div>
			</Bloco>

			<Bloco n="03" titulo="Raio" regra="Não existe canto vivo fora da grade">
				<div className="flex flex-wrap gap-lg">
					{[
						["rounded-none", "0px"],
						["rounded-xs", "4px"],
						["rounded-sm", "8px"],
						["rounded-md", "14px"],
						["rounded-lg", "20px"],
						["rounded-xl", "32px"],
						["rounded-full", "pílula"],
					].map(([classe, px]) => (
						<div key={classe} className="flex flex-col gap-sm">
							<div className={`${classe} size-xxl bg-surface-strong border border-hairline`} />
							<span className="text-micro text-muted tabular-nums">{px}</span>
							<span className="text-micro text-muted-soft">{classe}</span>
						</div>
					))}
				</div>
			</Bloco>

			<Bloco n="04" titulo="Espaço" regra="Base 4px, micro-passo 2px">
				{/* As classes vão literais no fonte de propósito: o Tailwind varre texto,
				    e `w-${nome}` montado em runtime nunca gera utilitária. */}
				<div className="flex flex-col gap-sm">
					{[
						["p-xxs", "w-xxs", "2px"],
						["p-xs", "w-xs", "4px"],
						["p-sm", "w-sm", "8px"],
						["p-md", "w-md", "12px"],
						["p-base", "w-base", "16px"],
						["p-lg", "w-lg", "24px"],
						["p-xl", "w-xl", "32px"],
						["p-xxl", "w-xxl", "48px"],
						["p-section", "w-section", "64px"],
					].map(([nome, largura, px]) => (
						<div key={nome} className="flex items-center gap-base">
							<span className="text-micro text-muted w-[92px]">{nome}</span>
							<span className={`block h-sm bg-primary rounded-xs ${largura}`} />
							<span className="text-micro text-muted-soft tabular-nums">{px}</span>
						</div>
					))}
				</div>

				<h3 className="text-title font-medium text-ink mt-xl mb-md">Densidade e trilho</h3>
				<div className="flex flex-wrap items-end gap-lg">
					{[
						["h-row-compact", "44px"],
						["h-row-default", "52px"],
						["h-row-roomy", "64px"],
					].map(([classe, px]) => (
						<div key={classe} className="flex flex-col gap-sm">
							<div
								className={`${classe} w-xxl bg-surface-soft border border-hairline-soft rounded-xs`}
							/>
							<span className="text-micro text-muted tabular-nums">{px}</span>
							<span className="text-micro text-muted-soft">{classe}</span>
						</div>
					))}
					<div className="flex flex-col gap-sm">
						<div className="w-rail h-md bg-surface-strong rounded-xs" />
						<span className="text-micro text-muted tabular-nums">260px</span>
						<span className="text-micro text-muted-soft">w-rail</span>
					</div>
				</div>
			</Bloco>

			<Bloco n="05" titulo="Elevação" regra="Uma sombra no sistema inteiro">
				<div className="flex flex-wrap gap-lg items-start">
					<div className="flex flex-col gap-sm">
						<div className="size-section rounded-md bg-surface-card shadow-card" />
						<span className="text-micro text-muted-soft">shadow-card</span>
					</div>
					<div className="flex flex-col gap-sm">
						<div className="size-section rounded-md bg-surface-card border border-hairline-soft" />
						<span className="text-micro text-muted-soft">o plano: fio, sem sombra</span>
					</div>
				</div>
				<p className="text-caption-sm text-muted mt-md max-w-[62ch]">
					<code>shadow-inner</code>, <code>shadow-lg</code> e <code>drop-shadow-*</code> não existem
					neste projeto — as famílias foram apagadas no <code>@theme</code>.
				</p>
			</Bloco>

			<Bloco n="06" titulo="Movimento" regra="Uma curva só">
				<p className="text-body-sm text-ink-body max-w-[62ch]">
					<code>--ease-standard</code> é <code>cubic-bezier(.22, 1, .36, 1)</code> e vale como
					padrão de toda transição: passe o cursor no quadro abaixo.
				</p>
				<div className="mt-lg h-xxl w-full max-w-[420px] bg-surface-soft rounded-sm p-xs group">
					<div className="h-full w-xxl bg-primary rounded-xs transition-transform duration-300 group-hover:translate-x-[336px]" />
				</div>
			</Bloco>
		</main>
	);
}
