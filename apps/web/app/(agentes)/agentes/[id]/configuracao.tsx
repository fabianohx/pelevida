"use client";

import { useActionState, useId, useState, useTransition } from "react";
import { type Resposta, type RespostaDaProva, salvarPrompt, testarPrompt } from "./actions";
import { Formatado } from "./bolha";
import { centavos, ENTRADA } from "./estilo";

/**
 * Como este agente fala, e a prova disso antes de salvar.
 *
 * As duas metades ficam lado a lado de propósito. Editar o prompt sem ver o
 * efeito é uma aposta às cegas: a dona muda uma frase, salva, e só descobre o
 * resultado quando alguém escrever. Aqui a prova roda com o texto que está no
 * campo — ainda não salvo — e as cinco perguntas são sempre as mesmas, para que
 * a diferença entre duas rodadas seja o efeito da mudança dela.
 */

const VAZIO: Resposta = {};

export function Configuracao({
	id,
	nome,
	prompt,
	exemplos,
	regras,
}: {
	id: string;
	nome: string;
	prompt: string;
	exemplos: number;
	regras: number;
}) {
	const [resposta, aoSalvar, salvando] = useActionState(salvarPrompt, VAZIO);
	const [texto, setTexto] = useState(prompt);
	const [comoSeChama, setNome] = useState(nome);
	const [provas, setProvas] = useState<RespostaDaProva[] | null>(null);
	const [provando, comecar] = useTransition();
	const campoDoNome = useId();
	const campo = useId();

	const sujo = texto !== prompt || comoSeChama !== nome;

	return (
		<div className="grid gap-lg lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
			<form
				action={aoSalvar}
				className="flex h-fit flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg"
			>
				{/* O id do agente vai no formulário: a ação escreve numa linha, não "na" linha. */}
				<input type="hidden" name="agentId" value={id} />

				<div className="flex flex-col gap-xs">
					<label htmlFor={campoDoNome} className="text-body-sm font-medium text-ink">
						Nome
					</label>
					<input
						id={campoDoNome}
						name="nome"
						maxLength={60}
						value={comoSeChama}
						onChange={(e) => setNome(e.target.value)}
						className={ENTRADA}
					/>
				</div>

				<div className="flex flex-col gap-xs">
					<label htmlFor={campo} className="text-body-sm font-medium text-ink">
						O que este agente faz
					</label>
					<p className="m-0 text-caption-sm text-muted">
						Isto <strong className="font-medium text-ink">soma</strong> ao prompt-mestre da Base de
						IA. Não substitui, e não afrouxa os limites da plataforma: pedir aqui para responder
						sobre preço não faz ele responder sobre preço.
					</p>
					<textarea
						id={campo}
						name="prompt"
						rows={16}
						value={texto}
						onChange={(e) => setTexto(e.target.value)}
						className={ENTRADA}
					/>
				</div>

				<div className="flex flex-wrap items-center gap-md">
					<button
						type="submit"
						disabled={salvando}
						className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary
						           transition-colors hover:bg-primary-active disabled:opacity-60"
					>
						{salvando ? "Salvando…" : "Salvar"}
					</button>
					<button
						type="button"
						onClick={() =>
							comecar(async () => {
								setProvas(null);
								setProvas(await testarPrompt(id, texto));
							})
						}
						disabled={provando}
						className="rounded-md border border-hairline px-md py-md text-caption-sm text-muted
						           transition-colors hover:border-border-strong hover:bg-surface-soft
						           hover:text-ink disabled:opacity-60"
					>
						{provando ? "Testando…" : "Testar sem salvar"}
					</button>
					{sujo && !salvando && (
						<span className="text-caption-sm text-muted">Alterado e ainda não salvo.</span>
					)}
					{resposta.feito && (
						<span role="status" className="text-caption-sm text-muted">
							{resposta.feito}
						</span>
					)}
					{resposta.erro && (
						<span role="alert" className="text-caption-sm text-error">
							{resposta.erro}
						</span>
					)}
				</div>

				<p className="m-0 border-t border-hairline-soft pt-md text-caption-sm text-muted">
					O jeito de falar não se descreve neste campo — ele se ensina por exemplo.{" "}
					{exemplos > 0
						? `${exemplos} ${exemplos === 1 ? "exemplo já entrou" : "exemplos já entraram"}, em Jeito de falar.`
						: "Nenhum exemplo entrou ainda — comece por Jeito de falar."}{" "}
					{regras > 0
						? `${regras} ${regras === 1 ? "regra está ligada" : "regras estão ligadas"}, em Regras.`
						: "E o que ele nunca deve fazer vira linha em Regras."}
				</p>
			</form>

			<div className="flex h-fit flex-col gap-lg lg:sticky lg:top-[96px]">
				<Provas provas={provas} rodando={provando} />
				<Travas />
			</div>
		</div>
	);
}

/**
 * O que este prompt responderia, nas cinco perguntas que mais importam.
 *
 * Cada uma vem com o que ela prova, porque cinco respostas sem rótulo não dizem
 * qual olhar. E as que escalam aparecem **junto** das outras, de propósito: é
 * onde a dona vê que dinheiro e resultado clínico param antes do modelo, e que
 * nenhuma frase que ela escreva no campo muda isso.
 */
function Provas({
	provas,
	rodando,
}: {
	provas: readonly RespostaDaProva[] | null;
	rodando: boolean;
}) {
	const custo = provas?.reduce((s, p) => s + p.centavosDeDolar, 0) ?? 0;

	return (
		<section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg">
			<div className="flex items-baseline justify-between gap-md">
				<h2 className="m-0 text-body-sm font-medium text-ink">A prova</h2>
				{provas && (
					<span className="text-caption-sm text-muted tabular-nums">
						{centavos(custo)} nesta rodada
					</span>
				)}
			</div>

			{!provas && (
				<p className="m-0 text-caption-sm text-muted">
					{rodando
						? "Perguntando as cinco…"
						: "As mesmas cinco perguntas, sempre. Aperte “Testar sem salvar” e compare com a rodada anterior."}
				</p>
			)}

			{provas && (
				<ol className="m-0 flex list-none flex-col gap-md p-0">
					{provas.map((p) => (
						<li key={p.pergunta} className="flex flex-col gap-xs">
							<span className="text-body-sm text-ink">{p.pergunta}</span>
							{p.texto ? (
								<p className="m-0 rounded-md rounded-bl-xs bg-surface-soft px-md py-sm text-body-sm">
									<Formatado texto={p.texto} />
								</p>
							) : (
								<p className="m-0 rounded-md border border-hairline border-dashed px-md py-sm text-body-sm text-muted">
									<strong className="font-medium text-ink">
										{p.acao === "escalar" ? "Passou para uma pessoa." : "Barrado."}
									</strong>{" "}
									{p.motivo}
								</p>
							)}
							<span className="text-caption-sm text-muted">{p.prova}</span>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}

/**
 * O que nenhum prompt libera.
 *
 * Fica ao lado do campo, e não numa ajuda: é a primeira pergunta de quem vê um
 * robô respondendo cliente, e a resposta muda o que a pessoa escreve logo ali.
 *
 * Vale também sobre as **regras**: um "sempre" escrito lá não move nenhuma
 * destas linhas. Os trilhos da plataforma entram por último no prompt, depois de
 * tudo que a clínica escreveu.
 */
function Travas() {
	return (
		<section className="flex flex-col gap-sm rounded-md border border-hairline bg-surface-soft p-lg">
			<h2 className="m-0 text-body-sm font-medium text-ink">O que nenhum agente faz</h2>
			<ul className="m-0 flex list-none flex-col gap-sm p-0 text-caption-sm text-muted">
				{NUNCA.map((n) => (
					<li key={n.o} className="flex flex-col">
						<span className="text-ink">{n.o}</span>
						{n.porque}
					</li>
				))}
			</ul>
		</section>
	);
}

const NUNCA: readonly { o: string; porque: string }[] = [
	{ o: "Falar de valor", porque: "Vira recado para uma pessoa responder, sempre." },
	{
		o: "Prometer resultado",
		porque: "Expectativa de tratamento quem responde é gente — e a CFM 2.336 proíbe promessa.",
	},
	{ o: "Responder reclamação", porque: "Escala antes de o modelo ser chamado." },
	{
		o: "Ler a agenda ou o cadastro",
		porque: "Nenhum tem essas chaves. Não marca e não confirma.",
	},
	{
		o: "Dizer que fez alguma coisa",
		porque: "“Já agendei”, “marquei”, “enviei” são barrados. Ele não teria como ter feito.",
	},
];
