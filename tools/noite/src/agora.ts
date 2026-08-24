import { clinicasParaVarrer } from "@pelevia/tenancy";
import { varrerAClinica } from "./varrer";

/**
 * Roda a varredura **agora**, sem esperar as 3h.
 *
 * Existe porque o agendador é a parte que não dá para conferir olhando: ele
 * acorda uma vez por noite, e um defeito no meio da varredura só apareceria no
 * dia seguinte, no Radar de outra pessoa. Aqui a noite inteira roda em segundos
 * e o resultado sai no terminal.
 *
 * Ignora `last_swept_at` de propósito: rodar duas vezes no mesmo dia é o caso
 * de uso, e as gravações são idempotentes — `on conflict do nothing` sobre
 * `(client_id, kind, detected_on)` não deixa nascer card em dobro.
 *
 *     set -a; . ./.env.dev; set +a
 *     pnpm --filter @pelevia/noite agora [tenantId]
 */

async function principal(): Promise<void> {
	const alvo = process.argv[2];
	const fila = (await clinicasParaVarrer()).filter(
		(c) => alvo === undefined || c.tenantId === alvo,
	);

	if (fila.length === 0) {
		console.error(alvo ? `Clínica ${alvo} não está na fila.` : "Nenhuma clínica ativa.");
		process.exit(1);
	}

	for (const c of fila) {
		const t0 = Date.now();
		const r = await varrerAClinica(c, new Date());
		console.log(`\n── ${c.tenantId} (${c.fuso}) — ${Date.now() - t0}ms`);
		console.log(r.frase);
		console.log(JSON.stringify(r.contagem));
		console.log(r.relatorio === "" ? "(o gestor não escreveu relatório)" : `\n${r.relatorio}`);
	}
}

principal()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error("caiu:", e);
		process.exit(1);
	});
