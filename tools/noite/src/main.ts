import {
	type ClinicaNaFila,
	clinicasNaVez,
	fraseDaNoiteInteira,
	porShard,
	rodarNoite,
} from "@pelevia/core";
import { clinicasParaVarrer, marcarVarredura } from "@pelevia/tenancy";

/**
 * O processo da noite.
 *
 * Acorda de dez em dez minutos, pergunta ao catálogo quem está na vez e roda.
 * De dez em dez e não uma vez às 3h porque **um processo fora às 3h em ponto
 * pularia a noite inteira** — e a clínica descobriria pelo Radar vazio de
 * manhã, que parece "não havia nada" e não "não rodou".
 *
 * A decisão de quem roda é de `@pelevia/core`, que é função pura e testada. Aqui
 * é só o relógio, o catálogo e o `catch`.
 *
 * Como subir:
 *
 *     CONTROL_DATABASE_URL=... pnpm --filter @pelevia/noite start
 */

const INTERVALO_MS = 10 * 60 * 1000;

async function varrerAClinica(c: ClinicaNaFila): Promise<void> {
	/**
	 * A varredura em si — `rodarVarredura` mais os repositórios — entra aqui
	 * quando o compositor tiver fornecedor configurado por clínica. O que esta
	 * tarefa precisava era o **agendador**: quem roda, quando, e o que acontece
	 * quando um shard cai. Deixar a chamada explícita e vazia é mais honesto que
	 * um `TODO` escondido no meio de uma função de cem linhas.
	 */
	console.log(`[noite] ${c.tenantId} (${c.fuso}) na vez`);
}

async function umaRodada(agora: Date): Promise<void> {
	const fila = await clinicasParaVarrer();
	const naVez = clinicasNaVez(fila, agora);
	if (naVez.length === 0) return;

	const resumo = await rodarNoite(
		porShard(naVez),
		async (c) => {
			await varrerAClinica(c);
			/** Carimba **depois**: uma marcação otimista faria uma noite que estourou parecer feita. */
			await marcarVarredura(c.tenantId, agora);
		},
		(shard, erro) => console.error(`[noite] shard ${shard} fora:`, erro),
	);

	console.log(`[noite] ${fraseDaNoiteInteira(resumo)}`);
	for (const r of resumo.resultados) {
		if (!r.ok) console.error(`[noite] ${r.tenantId}: ${r.erro}`);
	}
}

async function principal(): Promise<void> {
	console.log("[noite] de pé, acordando de 10 em 10 minutos");

	for (;;) {
		try {
			await umaRodada(new Date());
		} catch (e) {
			/**
			 * O catálogo fora derruba a rodada, não o processo. Ele volta em dez
			 * minutos; sair aqui faria o supervisor reiniciar em laço enquanto o
			 * banco de controle estivesse indisponível.
			 */
			console.error("[noite] rodada falhou:", e instanceof Error ? e.message : e);
		}
		await new Promise((r) => setTimeout(r, INTERVALO_MS));
	}
}

principal().catch((e) => {
	console.error("[noite] caiu:", e);
	process.exit(1);
});
