import { MODELOS, montarCadeias, type RegistroClinico } from "@pelevia/core";

/**
 * O prontuário, com as correções à vista.
 *
 * A cadeia inteira aparece, inclusive o que foi corrigido. Um prontuário que
 * mostrasse só a versão vigente esconderia exatamente o que um conselho pede
 * para ver: o que estava escrito antes, e quando mudou.
 *
 * `supersedes` é o elo. Cada correção aponta para o registro que ela substitui,
 * e é isso que a tela desenha — a corrigida riscada, a correção abaixo dela.
 */

function rotuloDoCampo(template: RegistroClinico["template"], nome: string): string {
	return MODELOS[template]?.find((c) => c.nome === nome)?.rotulo ?? nome;
}

function quando(d: Date): string {
	return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function Prontuario({ registros }: { registros: RegistroClinico[] }) {
	if (registros.length === 0) {
		return (
			<p className="text-body-sm text-muted max-w-[62ch]">
				Nada registrado ainda. O prontuário é preenchido no atendimento, pelo profissional.
			</p>
		);
	}

	/**
	 * A montagem das cadeias é do domínio, e é testada lá: ela tem armadilhas
	 * que não aparecem olhando a tela — correção órfã que some, ciclo que trava.
	 */
	return (
		<ol className="list-none m-0 p-0 flex flex-col gap-lg max-w-[720px]">
			{montarCadeias(registros).map((cadeia) => {
				return (
					<li key={cadeia[0]?.id} className="border border-hairline-soft rounded-md p-lg">
						{cadeia.map((r, i) => {
							const substituido = i < cadeia.length - 1;
							return (
								<div
									key={r.id}
									className={i > 0 ? "mt-md pt-md border-t border-hairline-soft" : ""}
								>
									<div className="flex items-baseline gap-sm">
										<span className="text-caption-sm text-ink font-medium">
											{i === 0 ? "Registrado" : "Corrigido"} em {quando(r.criadoEm)}
										</span>
										{substituido ? (
											<span className="text-micro text-muted">substituído abaixo</span>
										) : null}
										{i > 0 ? (
											<span className="text-micro text-muted">
												corrige o registro de {quando(cadeia[i - 1]?.criadoEm as Date)}
											</span>
										) : null}
									</div>

									{/*
									  A versão substituída fica riscada, não some. É o que
									  responde "o que estava escrito antes" — a pergunta que
									  um conselho faz, e a única que um prontuário mutável
									  não consegue responder.
									*/}
									<dl
										className={`grid grid-cols-[140px_minmax(0,1fr)] gap-y-xs mt-sm m-0 ${
											substituido ? "text-muted line-through decoration-hairline" : "text-ink"
										}`}
									>
										{Object.entries(r.body).map(([nome, valor]) => (
											<div key={nome} className="contents">
												<dt className="text-caption-sm text-muted">
													{rotuloDoCampo(r.template, nome)}
												</dt>
												<dd className="text-caption-sm m-0">{String(valor)}</dd>
											</div>
										))}
									</dl>
								</div>
							);
						})}
					</li>
				);
			})}
		</ol>
	);
}
