import { type CorpoClinico, conteudoIntacto, hashDoConteudo } from "./hash";
import type { Modelo, Rejeicao } from "./modelo";
import { validarCorpo } from "./modelo";

/**
 * Escrever e corrigir prontuário.
 *
 * Corrigir não é editar. A linha antiga fica onde está e a nova aponta para
 * ela — é essa cadeia que um auditor lê, e o que ele procura não é o texto
 * certo, é a prova de que o texto errado não sumiu.
 */

export interface RegistroClinico {
	id: string;
	clientId: string;
	attendanceId: string | null;
	authorId: string;
	template: Modelo;
	body: CorpoClinico;
	contentHash: Uint8Array;
	supersedes: string | null;
	criadoEm: Date;
}

/** O que vai para o banco. Sem `id` e sem `criadoEm`: quem decide é o banco. */
export interface RegistroParaGravar {
	clientId: string;
	attendanceId: string | null;
	authorId: string;
	template: Modelo;
	body: CorpoClinico;
	contentHash: Buffer;
	supersedes: string | null;
}

export type ResultadoDeEscrita =
	| { ok: true; registro: RegistroParaGravar }
	| { ok: false; rejeicoes: Rejeicao[] };

export interface PedidoDeRegistro {
	clientId: string;
	attendanceId: string | null;
	authorId: string;
	template: Modelo;
	campos: Record<string, unknown>;
}

export function prepararRegistro(pedido: PedidoDeRegistro): ResultadoDeEscrita {
	const validado = validarCorpo(pedido.template, pedido.campos);
	if (!validado.ok) return validado;

	return {
		ok: true,
		registro: {
			clientId: pedido.clientId,
			attendanceId: pedido.attendanceId,
			authorId: pedido.authorId,
			template: pedido.template,
			body: validado.corpo,
			contentHash: hashDoConteudo(validado.corpo),
			supersedes: null,
		},
	};
}

export type MotivoDeRecusaDeCorrecao = "ja_corrigido" | "outro_cliente";

export type ResultadoDeCorrecao =
	| { ok: true; registro: RegistroParaGravar }
	| { ok: false; rejeicoes: Rejeicao[] }
	| { ok: false; recusa: MotivoDeRecusaDeCorrecao };

/**
 * A correção.
 *
 * Herda cliente e atendimento do original — corrigir um registro não pode
 * mudá-lo de paciente, e um dedo errado num formulário não deveria conseguir
 * mover uma anotação clínica de prontuário. **O autor é quem corrige agora**,
 * não quem escreveu antes: a correção é um ato de alguém.
 */
export function prepararCorrecao(
	original: RegistroClinico,
	autorId: string,
	campos: Record<string, unknown>,
	jaCorrigido = false,
): ResultadoDeCorrecao {
	if (jaCorrigido) return { ok: false, recusa: "ja_corrigido" };

	const validado = validarCorpo(original.template, campos);
	if (!validado.ok) return validado;

	return {
		ok: true,
		registro: {
			clientId: original.clientId,
			attendanceId: original.attendanceId,
			authorId: autorId,
			template: original.template,
			body: validado.corpo,
			contentHash: hashDoConteudo(validado.corpo),
			supersedes: original.id,
		},
	};
}

/**
 * A versão que vale, e a trilha que levou até ela.
 *
 * A tela mostra a última; a trilha continua acessível porque é ela que
 * responde "o que estava escrito antes" — a pergunta que motivou a correção.
 */
export function versaoAtual(cadeia: readonly RegistroClinico[]): RegistroClinico | null {
	const corrigidos = new Set(
		cadeia.map((r) => r.supersedes).filter((s): s is string => s !== null),
	);
	const folhas = cadeia.filter((r) => !corrigidos.has(r.id));
	return folhas.sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime())[0] ?? null;
}

export interface Divergencia {
	id: string;
	criadoEm: Date;
}

/**
 * Confere a cadeia inteira contra os hashes guardados.
 *
 * Roda sobre o que veio do banco, não sobre o que está em memória — o ataque
 * que isto detecta é `update` no Postgres com o gatilho desabilitado, e nesse
 * caminho a aplicação nunca viu o valor novo.
 */
export function conferirIntegridade(cadeia: readonly RegistroClinico[]): Divergencia[] {
	return cadeia
		.filter((r) => !conteudoIntacto(r.body, r.contentHash))
		.map((r) => ({ id: r.id, criadoEm: r.criadoEm }));
}
