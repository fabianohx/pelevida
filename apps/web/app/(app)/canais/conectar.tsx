"use client";

import { useActionState, useState } from "react";
import { conectarOficial, conectarPorQr, type Resposta } from "./actions";

/**
 * As duas formas de conectar, lado a lado e com o custo à vista.
 *
 * A oficial vem primeiro e sem alerta; a de QR vem com o texto inteiro aberto e
 * o botão desligado até a caixa ser marcada. **O texto não fica atrás de um
 * "saiba mais"** — quem não lê é exatamente quem vai perder o número.
 */

const CAMPO =
	"h-row-compact px-base border border-hairline rounded-sm text-body-sm " +
	"hover:border-border-strong focus:border-ink outline-none";
const BOTAO =
	"h-row-compact px-base rounded-sm border border-hairline text-body-sm text-ink " +
	"hover:border-border-strong disabled:text-muted-soft disabled:hover:border-hairline " +
	"transition-colors";

const VAZIO: Resposta = {};

function Aviso({ r }: { r: Resposta }) {
	if (r.erro) return <p className="text-caption-sm text-error mt-sm">{r.erro}</p>;
	if (r.feito) return <p className="text-caption-sm text-ink-body mt-sm">{r.feito}</p>;
	return null;
}

export function Oficial() {
	const [r, agir, pendente] = useActionState(conectarOficial, VAZIO);

	return (
		<form action={agir} className="border border-hairline-soft rounded-md p-lg max-w-[520px]">
			<h3 className="text-title font-medium text-ink m-0">Canal oficial da Meta</h3>
			<p className="text-caption-sm text-ink-body mt-xs">
				Cobra por conversa. Não é bloqueado por volume e exige template aprovado depois de 24h sem
				mensagem da cliente.
			</p>

			<div className="flex flex-col gap-sm mt-base">
				<input name="telefone" placeholder="+5562999990000" className={CAMPO} required />
				{/*
				  O ID do número vem do painel da Meta e é o que chega em todo
				  webhook. Sem ele, entrega e resposta chegam e não acham a clínica.
				*/}
				<input
					name="providerId"
					placeholder="ID do número na Meta"
					inputMode="numeric"
					className={CAMPO}
					required
				/>
				<button type="submit" disabled={pendente} className={`${BOTAO} self-start`}>
					Cadastrar
				</button>
			</div>
			<Aviso r={r} />
		</form>
	);
}

export function PorQr({ texto, versao }: { texto: string; versao: number }) {
	const [aceito, setAceito] = useState(false);
	const [r, agir, pendente] = useActionState(conectarPorQr, VAZIO);

	return (
		<form action={agir} className="border border-hairline rounded-md p-lg max-w-[520px]">
			<h3 className="text-title font-medium text-ink m-0">Conectar por QR Code</h3>
			<p className="text-caption-sm text-ink-body mt-xs">
				Sem custo por mensagem. Usa o WhatsApp comum da clínica, de um jeito que o WhatsApp não
				autoriza.
			</p>

			{/*
			  O texto inteiro, aberto, com a versão à vista. O `versao` viaja no
			  formulário para a ação recusar um aceite dado sobre um texto antigo.
			*/}
			<div
				className="mt-base p-base rounded-sm bg-surface-soft text-caption-sm text-ink
				           whitespace-pre-line max-h-[280px] overflow-y-auto"
			>
				{texto}
			</div>
			<p className="text-micro text-muted mt-xxs">Versão {versao} do aviso.</p>
			<input type="hidden" name="versao" value={versao} />

			<label className="flex items-start gap-sm mt-base cursor-pointer">
				<input
					type="checkbox"
					name="aceite"
					checked={aceito}
					onChange={(e) => setAceito(e.target.checked)}
					className="mt-[3px]"
				/>
				<span className="text-caption-sm text-ink">
					Li o aviso e entendo que posso perder este número para sempre.
				</span>
			</label>

			<div className="flex gap-sm mt-base">
				<input
					name="telefone"
					placeholder="+5562999990000"
					className={`${CAMPO} flex-1`}
					required
				/>
				{/*
				  Desligado até o aceite. É a barreira mais fraca das três — a tela
				  pode ter bug, e por isso o `check` do banco recusa a linha também.
				*/}
				<button type="submit" disabled={pendente || !aceito} className={BOTAO}>
					Conectar
				</button>
			</div>
			<Aviso r={r} />
		</form>
	);
}
