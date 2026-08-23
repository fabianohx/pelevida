"use client";

import { calcularVenda, type EspecieDeItem, emReais, fraseDoTotal } from "@pelevia/core/browser";
import { useActionState, useId, useState } from "react";
import { desfazerVenda, type Resposta, registrarVenda } from "./actions";

/**
 * O caixa.
 *
 * Densidade folgada, como manda o `DESIGN.md`: são poucas linhas por venda e a
 * pessoa está com uma cliente na frente. Tabela apertada aqui economiza pixel e
 * gasta atenção.
 */

const VAZIO: Resposta = {};

export interface OpcaoDeCatalogo {
	id: string;
	nome: string;
	precoCents: number;
	especie: EspecieDeItem;
}

interface Linha {
	chave: number;
	especie: EspecieDeItem;
	catalogoId: string;
	descricao: string;
	quantidade: string;
	unitario: string;
	desconto: string;
	sessoes: string;
}

const linhaVazia = (chave: number): Linha => ({
	chave,
	especie: "service",
	catalogoId: "",
	descricao: "",
	quantidade: "1",
	unitario: "",
	desconto: "",
	sessoes: "",
});

export function Caixa({
	clientes,
	catalogo,
}: {
	clientes: ReadonlyArray<{ id: string; nome: string }>;
	catalogo: readonly OpcaoDeCatalogo[];
}) {
	const [resposta, aoRegistrar, registrando] = useActionState(registrarVenda, VAZIO);
	const [linhas, setLinhas] = useState<Linha[]>([linhaVazia(0)]);
	const [descontoGeral, setDescontoGeral] = useState("");
	const clienteId = useId();

	const trocar = (chave: number, campo: keyof Linha, valor: string) =>
		setLinhas((atual) => atual.map((l) => (l.chave === chave ? { ...l, [campo]: valor } : l)));

	const escolherDoCatalogo = (chave: number, catalogoId: string) => {
		const opcao = catalogo.find((o) => o.id === catalogoId);
		setLinhas((atual) =>
			atual.map((l) =>
				l.chave === chave
					? {
							...l,
							catalogoId,
							/** O preço vem da tabela e continua editável: desconto de balcão existe. */
							descricao: opcao?.nome ?? l.descricao,
							unitario: opcao ? (opcao.precoCents / 100).toFixed(2).replace(".", ",") : l.unitario,
							especie: opcao?.especie ?? l.especie,
						}
					: l,
			),
		);
	};

	/**
	 * A prévia usa a **mesma função** que o servidor.
	 *
	 * Duas contas de dinheiro, uma na tela e outra no banco, divergem — e a
	 * divergência aparece na frente da cliente, depois de ela já ter ouvido o
	 * total.
	 */
	const previa = calcularVenda({
		itens: linhas
			.filter((l) => l.descricao.trim() !== "" && l.unitario.trim() !== "")
			.map((l) => ({
				especie: l.especie,
				serviceId: l.especie === "product" ? null : l.catalogoId || null,
				productId: l.especie === "product" ? l.catalogoId || null : null,
				descricao: l.descricao,
				quantidade: Number(l.quantidade) || 0,
				unitarioCents: paraCentavos(l.unitario),
				descontoCents: paraCentavos(l.desconto),
				sessoes: Number(l.sessoes) > 0 ? Number(l.sessoes) : null,
			})),
		descontoGeralCents: paraCentavos(descontoGeral),
	});

	return (
		<form action={aoRegistrar} className="flex flex-col gap-lg">
			<input type="hidden" name="itens" value={linhas.length} />

			<div className="flex flex-col gap-xs max-w-[420px]">
				<label htmlFor={clienteId} className="text-caption-sm text-muted">
					Cliente
				</label>
				<select id={clienteId} name="clientId" className={ENTRADA} defaultValue="">
					<option value="" disabled>
						Escolha
					</option>
					{clientes.map((c) => (
						<option key={c.id} value={c.id}>
							{c.nome}
						</option>
					))}
				</select>
			</div>

			<table className="w-full border-collapse">
				<thead>
					<tr className="border-b border-hairline text-left">
						<th className={TH}>Item</th>
						<th className={`${TH} w-[90px]`}>Qtd</th>
						<th className={`${TH} w-[130px]`}>Valor</th>
						<th className={`${TH} w-[130px]`}>Desconto</th>
						<th className={`${TH} w-[100px]`}>Sessões</th>
						<th className={`${TH} w-[110px] text-right`}>Total</th>
						<th className="w-[44px]" />
					</tr>
				</thead>
				<tbody>
					{linhas.map((l, i) => (
						<tr key={l.chave} className="border-b border-hairline">
							<td className={TD}>
								<input type="hidden" name={`item.${i}.especie`} value={l.especie} />
								<input
									type="hidden"
									name={`item.${i}.${l.especie === "product" ? "productId" : "serviceId"}`}
									value={l.catalogoId}
								/>
								<select
									aria-label="Do catálogo"
									value={l.catalogoId}
									onChange={(e) => escolherDoCatalogo(l.chave, e.target.value)}
									className={`${ENTRADA} mb-xs`}
								>
									<option value="">Item avulso</option>
									{catalogo.map((o) => (
										<option key={o.id} value={o.id}>
											{o.nome}
										</option>
									))}
								</select>
								<input
									name={`item.${i}.descricao`}
									aria-label="Descrição"
									value={l.descricao}
									onChange={(e) => trocar(l.chave, "descricao", e.target.value)}
									className={ENTRADA}
								/>
							</td>
							<td className={TD}>
								<input
									name={`item.${i}.quantidade`}
									aria-label="Quantidade"
									inputMode="numeric"
									value={l.quantidade}
									onChange={(e) => trocar(l.chave, "quantidade", e.target.value)}
									className={ENTRADA}
								/>
							</td>
							<td className={TD}>
								<input
									name={`item.${i}.unitario`}
									aria-label="Valor"
									inputMode="decimal"
									placeholder="0,00"
									value={l.unitario}
									onChange={(e) => trocar(l.chave, "unitario", e.target.value)}
									className={ENTRADA}
								/>
							</td>
							<td className={TD}>
								<input
									name={`item.${i}.desconto`}
									aria-label="Desconto"
									inputMode="decimal"
									placeholder="0,00"
									value={l.desconto}
									onChange={(e) => trocar(l.chave, "desconto", e.target.value)}
									className={ENTRADA}
								/>
							</td>
							<td className={TD}>
								<input
									name={`item.${i}.sessoes`}
									aria-label="Sessões"
									inputMode="numeric"
									/** Só pacote concede sessão; nos outros o campo não faz sentido. */
									disabled={l.especie !== "package"}
									value={l.sessoes}
									onChange={(e) => trocar(l.chave, "sessoes", e.target.value)}
									className={`${ENTRADA} disabled:opacity-40`}
								/>
							</td>
							<td className={`${TD} text-right tabular-nums`}>
								{emReais(
									Math.max(
										0,
										paraCentavos(l.unitario) * (Number(l.quantidade) || 0) -
											paraCentavos(l.desconto),
									),
								)}
							</td>
							<td className={TD}>
								{linhas.length > 1 && (
									<button
										type="button"
										aria-label="Remover item"
										onClick={() => setLinhas((a) => a.filter((x) => x.chave !== l.chave))}
										className="text-caption-sm text-muted"
									>
										×
									</button>
								)}
							</td>
						</tr>
					))}
				</tbody>
			</table>

			<div className="flex items-end justify-between gap-lg">
				<button
					type="button"
					onClick={() => setLinhas((a) => [...a, linhaVazia(Date.now())])}
					className="rounded-full border border-hairline px-lg py-sm text-caption-sm"
				>
					Mais um item
				</button>

				<div className="flex items-end gap-lg">
					<div className="flex flex-col gap-xs">
						<span className="text-caption-sm text-muted">Desconto na venda</span>
						<input
							name="descontoGeral"
							aria-label="Desconto na venda"
							inputMode="decimal"
							placeholder="0,00"
							value={descontoGeral}
							onChange={(e) => setDescontoGeral(e.target.value)}
							className={`${ENTRADA} w-[130px]`}
						/>
					</div>
					<p className="m-0 text-body-sm">
						{previa.ok ? (
							<span className="font-medium">{fraseDoTotal(previa.venda)}</span>
						) : (
							<span className="text-muted">—</span>
						)}
					</p>
				</div>
			</div>

			<div className="flex items-center gap-md">
				<button
					type="submit"
					disabled={registrando || !previa.ok}
					className="rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60"
				>
					{registrando ? "Registrando…" : "Registrar venda"}
				</button>
				<Aviso resposta={resposta} />
				{!previa.ok && previa.recusas[0] && (
					<span className="text-caption-sm text-muted">{previa.recusas[0].mensagem}</span>
				)}
			</div>
		</form>
	);
}

export function Cancelar({ saleId }: { saleId: string }) {
	const [resposta, aoCancelar, cancelando] = useActionState(desfazerVenda, VAZIO);
	const [aberto, setAberto] = useState(false);

	if (!aberto) {
		return (
			<button
				type="button"
				onClick={() => setAberto(true)}
				className="text-caption-sm text-muted underline"
			>
				Cancelar
			</button>
		);
	}

	return (
		<form action={aoCancelar} className="flex items-center gap-sm">
			<input type="hidden" name="saleId" value={saleId} />
			<input
				name="motivo"
				aria-label="Motivo do cancelamento"
				placeholder="Por quê?"
				className={`${ENTRADA} w-[220px]`}
			/>
			<button type="submit" disabled={cancelando} className="text-caption-sm text-error">
				Confirmar
			</button>
			<Aviso resposta={resposta} />
		</form>
	);
}

function Aviso({ resposta }: { resposta: Resposta }) {
	if (resposta.erro) {
		return (
			<span role="alert" className="text-caption-sm text-error">
				{resposta.erro}
			</span>
		);
	}
	if (resposta.feito) {
		return (
			<span role="status" className="text-caption-sm text-muted">
				{resposta.feito}
			</span>
		);
	}
	return null;
}

/**
 * A mesma leitura que o servidor faz.
 *
 * Aqui devolve 0 no ilegível porque é só a prévia; o servidor recusa. Dois
 * comportamentos de propósito: a tela não pode travar a cada tecla digitada,
 * e o banco não pode aceitar o que a tela deixou passar.
 */
function paraCentavos(texto: string): number {
	const t = texto.trim();
	if (t === "") return 0;
	const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
	return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}

const TH = "py-sm text-caption-sm font-normal text-muted";
const TD = "py-md pr-md align-top";
const ENTRADA =
	"w-full rounded-sm border border-hairline bg-surface-card px-md py-sm text-body-sm text-ink";
