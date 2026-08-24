/**
 * A cola entre o Next e o resto do sistema.
 *
 * Mora num pacote e não em `apps/web/lib` porque o app da profissional precisa
 * exatamente do mesmo portão. Duas cópias de autenticação divergem, e a que
 * diverge é sempre a que ninguém está lendo.
 */

export { type Contexto, comClinica, comConvite, exigirClinica, exigirSessao } from "./guard";
export {
	abrirSessao,
	COOKIE,
	fecharSessao,
	lerSessao,
	trocarClinica,
} from "./session";
