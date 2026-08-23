import { exigirClinica } from "@pelevia/app-kit";
import { actionsOf, type Role } from "@pelevia/core";
import { contadoresDaShell, lerCanais, withTenant } from "@pelevia/tenancy";
import type { ReactNode } from "react";
import { type GrupoDoTrilho, TRILHO } from "./_components/shell/modelo";
import { type EstadoDoCanal, Shell } from "./_components/shell/shell";

/**
 * O esqueleto do app. Tudo aqui dentro já passou por `exigirClinica`, então
 * nenhuma página filha precisa lembrar de checar sessão — e nenhuma pode
 * esquecer.
 *
 * O trilho é filtrado por papel **antes** de chegar ao cliente: item que a
 * pessoa não pode abrir não vai no HTML. Esconder no navegador seria decoração
 * — o portão de verdade continua sendo o `comClinica` de cada página.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
	const ctx = await exigirClinica();
	const podem = new Set(actionsOf(ctx.role));

	const grupos: GrupoDoTrilho[] = TRILHO.map((g) => ({
		titulo: g.titulo,
		itens: g.itens.filter((i) => podem.has(i.acao)),
	})).filter((g) => g.itens.length > 0);

	/**
	 * Uma transação para os dois: o trilho aparece em toda navegação, e abrir
	 * duas conexões por clique é o custo que só a clínica grande sente. Ficam em
	 * série de propósito — uma conexão processa uma consulta por vez, então
	 * `Promise.all` aqui não paralelizaria coisa nenhuma.
	 *
	 * O fuso vem de `loc`, não do padrão: "hoje" é o dia **da clínica**, e uma
	 * clínica fora de Brasília veria o selo da agenda virar na hora errada.
	 */
	const { contadores, canais } = await withTenant(ctx.tenantId, async (tx, loc) => ({
		contadores: await contadoresDaShell(tx, new Date(), loc.timezone),
		canais: await lerCanais(tx),
	}));

	/**
	 * Vale o canal **em uso**: um número oficial conectado e um QR fora do ar
	 * não é "fora do ar" — a clínica continua falando. O rodapé mostra o melhor
	 * estado, e a tela de Canais mostra os dois.
	 */
	const vivo = canais.find((c) => c.estado === "connected");
	const emUso = vivo ?? canais[0];
	const canal: EstadoDoCanal =
		emUso === undefined
			? { estado: "nenhum" }
			: {
					estado: vivo ? "conectado" : "fora_do_ar",
					oficial: emUso.especie === "whatsapp_cloud",
				};

	return (
		<Shell
			grupos={grupos}
			contadores={contadores}
			identidade={{
				usuario: ctx.usuario,
				papel: PAPEL[ctx.role],
				clinica: ctx.clinica,
				cidade: ctx.cidade,
				uf: ctx.uf,
			}}
			canal={canal}
		>
			{children}
		</Shell>
	);
}

/**
 * O papel em português. O `role` cru é vocabulário de banco, não de tela.
 *
 * Tipado sobre `Role` de propósito: um papel novo quebra o build aqui em vez de
 * aparecer como "receptionist" no rodapé de alguém.
 */
const PAPEL: Record<Role, string> = {
	owner: "Dona",
	manager: "Gerência",
	receptionist: "Recepção",
	professional: "Profissional",
};
