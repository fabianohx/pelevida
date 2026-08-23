import type { DocumentoAssinado } from "@pelevia/core";

/**
 * Os documentos assinados, na ordem da cadeia.
 *
 * O número da cadeia aparece porque é ele que prova a ordem: os documentos são
 * encadeados por hash, e um buraco na numeração é a única evidência visível de
 * que alguém apagou uma linha.
 */
export function Documentos({ documentos }: { documentos: DocumentoAssinado[] }) {
	if (documentos.length === 0) {
		return (
			<p className="text-body-sm text-muted max-w-[62ch]">
				Nenhum documento assinado. Termo de consentimento e autorização de imagem são assinados na
				recepção, antes do procedimento.
			</p>
		);
	}

	return (
		<table className="w-full border-collapse max-w-[720px]">
			<thead>
				<tr className="border-b border-hairline">
					<th className="text-left text-micro text-muted font-medium py-sm">Nº</th>
					<th className="text-left text-micro text-muted font-medium py-sm">Documento</th>
					<th className="text-left text-micro text-muted font-medium py-sm">Assinado em</th>
				</tr>
			</thead>
			<tbody>
				{documentos.map((d) => (
					<tr key={d.id} className="border-b border-hairline-soft align-top">
						<td className="py-md text-caption-sm text-muted tabular-nums">{d.chainSeq}</td>
						<td className="py-md text-caption-sm text-ink">
							{d.templateId}
							<span className="block text-micro text-muted">versão {d.templateVersion}</span>
						</td>
						<td className="py-md text-caption-sm text-ink-body tabular-nums whitespace-nowrap">
							{new Date(d.evidencia.assinadoEm).toLocaleString("pt-BR", {
								dateStyle: "short",
								timeStyle: "short",
							})}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
