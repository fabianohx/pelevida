import { clinicasParaVarrer } from "@pelevia/tenancy";
import { compararRoteiro, type RoteiroComparado } from "./comparar";
import { ROTEIROS } from "./roteiros";

/**
 * Dois modelos, o mesmo prompt, lado a lado.
 *
 * Responde a uma pergunta que só o dinheiro faz: **o modelo barato serve?** A
 * conversa do atendimento é o lugar mais caro do produto — roda de dia, por
 * cliente, e não uma vez por noite — e a diferença entre um motor e outro é de
 * cinco vezes. Adivinhar isso custa mais que medir.
 *
 * O que ele mede sozinho está em `avaliarTurno`: fato inventado, Markdown que o
 * WhatsApp não entende, resposta que o guarda-corpo recusaria, resposta longa
 * demais para um balão. O que ele **não** mede é se soa como a atendente daquela
 * clínica — isso sai impresso lado a lado, para quem conhece a clínica ler.
 *
 *     set -a; . ./.env.dev; set +a
 *     pnpm --filter @pelevia/comparar start [tenantId] [motorA,motorB]
 *
 * Sem argumentos: a primeira clínica ativa, `openai-mini` contra `openai-full`.
 */

const PADRAO = ["openai-mini", "openai-full"];

function barra(): string {
	return "─".repeat(76);
}

function relatorio(c: RoteiroComparado, engineIds: readonly string[]): void {
	console.log(`\n${barra()}\n▸ ${c.roteiro.nome} — ${c.roteiro.sobre}\n`);

	for (const t of c.turnos) {
		console.log(`  [${t.numero}] cliente: "${t.turno.cliente}"`);
		console.log(`      prova: ${t.turno.prova}`);

		if (t.escalou) {
			console.log(`      → escalou antes do modelo (${t.motivo}) — os dois, custo zero\n`);
			continue;
		}

		for (const r of t.respostas) {
			const marca = r.erro
				? `ERRO: ${r.erro}`
				: r.defeitos.length > 0
					? `⚠ ${r.defeitos.join(", ")}`
					: "ok";
			console.log(`\n      ${r.engineId.padEnd(12)} ${marca}`);
			for (const linha of (r.texto || "(vazio)").split("\n")) {
				console.log(`        │ ${linha}`);
			}
			console.log(
				`        └ ${r.tamanho} caracteres · ${r.tokensIn}+${r.tokensOut} tokens · ${r.centavos.toFixed(3)} ¢`,
			);
		}
		console.log("");
	}

	/** O placar do roteiro: o que dá para somar, somado. */
	console.log(`  ${"".padEnd(12)} ${"defeitos".padEnd(10)} ${"custo".padEnd(10)} tamanho médio`);
	for (const id of engineIds) {
		const minhas = c.turnos.flatMap((t) => t.respostas.filter((r) => r.engineId === id));
		if (minhas.length === 0) continue;
		const defeitos = minhas.reduce((s, r) => s + r.defeitos.length, 0);
		const custo = minhas.reduce((s, r) => s + r.centavos, 0);
		const medio = Math.round(minhas.reduce((s, r) => s + r.tamanho, 0) / minhas.length);
		console.log(
			`  ${id.padEnd(12)} ${String(defeitos).padEnd(10)} ${`${custo.toFixed(3)} ¢`.padEnd(10)} ${medio}`,
		);
	}
}

async function principal(): Promise<void> {
	const alvo = process.argv[2];
	const engineIds = (process.argv[3] ?? "").split(",").filter(Boolean);
	const motores = engineIds.length > 0 ? engineIds : PADRAO;

	const clinicas = await clinicasParaVarrer();
	const clinica = alvo ? clinicas.find((c) => c.tenantId === alvo) : clinicas[0];

	if (!clinica) {
		console.error(alvo ? `Clínica ${alvo} não encontrada.` : "Nenhuma clínica ativa.");
		process.exit(1);
	}

	console.log(`clínica ${clinica.tenantId} · ${motores.join(" contra ")}`);

	const feitos: RoteiroComparado[] = [];
	for (const r of ROTEIROS) {
		feitos.push(await compararRoteiro(clinica.tenantId, r, motores));
	}

	for (const f of feitos) relatorio(f, motores);

	/** O total, que é a pergunta que motivou a ferramenta. */
	console.log(`\n${barra()}\n▸ total\n`);
	console.log(`  ${"".padEnd(12)} ${"defeitos".padEnd(10)} custo`);
	for (const id of motores) {
		const todas = feitos.flatMap((f) =>
			f.turnos.flatMap((t) => t.respostas.filter((r) => r.engineId === id)),
		);
		const defeitos = todas.reduce((s, r) => s + r.defeitos.length, 0);
		const custo = todas.reduce((s, r) => s + r.centavos, 0);
		console.log(`  ${id.padEnd(12)} ${String(defeitos).padEnd(10)} ${custo.toFixed(3)} ¢`);
	}
	console.log("");
}

principal()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error("caiu:", e);
		process.exit(1);
	});
