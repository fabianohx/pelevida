import { mkdir } from "node:fs/promises";
import type { SocketDoQr } from "@pelevia/adapters";
import { toE164BR } from "@pelevia/core";
import { ChannelError } from "@pelevia/ports";
import makeWASocket, {
	Browsers,
	DisconnectReason,
	isJidBroadcast,
	isJidGroup,
	isJidNewsletter,
	isLidUser,
	isPnUser,
	jidDecode,
	normalizeMessageContent,
	useMultiFileAuthState,
	type WAMessage,
	type WASocket,
} from "baileys";

/**
 * A conexão com o WhatsApp, por QR.
 *
 * A **única** dependência não oficial do sistema mora aqui. A biblioteca
 * reimplementa um protocolo fechado que muda sem aviso, e o contrato acima dela
 * é estreito de propósito: três métodos, nenhum com acesso a banco. O que vier
 * dela não alcança dado de clínica sem passar pelo adaptador.
 *
 * ## A sessão fica em disco
 *
 * `useMultiFileAuthState` grava as credenciais numa pasta. **Quem tem a pasta
 * tem a conta de WhatsApp da clínica** — é o mesmo poder de quem escaneia o QR.
 * Ela não entra no repositório (`.gitignore`) e deveria estar em volume com
 * permissão restrita quando isto rodar em servidor.
 *
 * A alternativa — guardar no Postgres, cifrado — é o certo para várias clínicas
 * num processo só. Hoje é um processo por número, e um caminho de disco é a
 * peça que não inventa complexidade antes de existir a segunda clínica.
 *
 * ## Reconexão
 *
 * A biblioteca cai. Cair faz parte, e o socket se reergue sozinho, com espera
 * crescente — **menos** quando o motivo é `loggedOut`: aí a sessão morreu, e
 * reconectar em laço contra um número desligado é o que transforma suspeita em
 * banimento. Quem decide suspender é o adaptador, que conta as quedas; quando
 * ele decide, `encerrar()` para o laço.
 */

export interface OpcoesDoSocket {
	/** O número deste canal, em E.164. */
	numero: string;
	/** Onde as credenciais da sessão ficam. Quem tem esta pasta tem a conta. */
	pasta: string;
	/** Um QR novo para escanear, com a hora em que ele morre. */
	aoGerarQr: (codigo: string, expiraEm: Date) => void;
	/** O socket abriu: dá para enviar. */
	aoAbrir: () => void;
	/**
	 * O socket caiu.
	 *
	 * Separado de `aoDesconectar`, que é do adaptador: aquele decide se o canal
	 * deve ser suspenso, este só avisa o processo de que não dá para enviar
	 * agora. Um socket só aceita um observador de queda, e os dois interesses
	 * são diferentes.
	 */
	aoFechar: () => void;
	registrar?: (linha: string) => void;
}

/** O socket, mais o que só o processo em volta precisa. */
export type SocketVivo = SocketDoQr & { encerrar(): Promise<void> };

/**
 * Quanto tempo um QR vale.
 *
 * A biblioteca dá sessenta segundos ao primeiro e vinte aos seguintes. Vinte é
 * o número honesto: a tela mostrando um código morto faz a dona apontar o
 * celular para nada e concluir que o sistema não funciona.
 */
const QR_VIVE_MS = 20_000;

const ESPERA_INICIAL_MS = 5_000;
const ESPERA_MAXIMA_MS = 60_000;

/**
 * O formato de registro que a biblioteca pede.
 *
 * Escrito aqui em vez de importado: `ILogger` mora em `baileys/lib/Utils/logger`
 * e **não** sai pelo barril do pacote. Importar pelo caminho interno seria
 * amarrar o build a um arquivo que a próxima versão move sem avisar.
 */
interface RegistroDaBiblioteca {
	level: string;
	child(o: Record<string, unknown>): RegistroDaBiblioteca;
	trace(o: unknown, m?: string): void;
	debug(o: unknown, m?: string): void;
	info(o: unknown, m?: string): void;
	warn(o: unknown, m?: string): void;
	error(o: unknown, m?: string): void;
}

/**
 * O registro da biblioteca, calado.
 *
 * `pino` no nível padrão despeja cada quadro do protocolo no terminal, e o que
 * importa deste processo — o QR, a conexão, o envio — some no meio. Só aviso e
 * erro passam.
 */
function registroCalado(registrar: (linha: string) => void): RegistroDaBiblioteca {
	const nada = () => {};
	const logger: RegistroDaBiblioteca = {
		level: "warn",
		child: () => logger,
		trace: nada,
		debug: nada,
		info: nada,
		warn: (_o, m) => registrar(`biblioteca: ${m ?? ""}`),
		error: (_o, m) => registrar(`biblioteca: ${m ?? ""}`),
	};
	return logger;
}

/** `+5562999996208` → `5562999996208@s.whatsapp.net`. */
function jidDoTelefone(e164: string): string {
	return `${e164.replace(/\D/g, "")}@s.whatsapp.net`;
}

/**
 * `5562999996208@s.whatsapp.net` → `+5562999996208`.
 *
 * Passa por `toE164BR` porque é ela que escreveu `clients.phone_e164`, e a
 * chave de leitura tem que sair da mesma função que a de escrita — senão a
 * busca por quem mandou "PARE" erra por uma grafia. Quando ela recusa (número
 * de fora, formato estranho), sobra o cru: essa pessoa não é cliente da
 * clínica, mas ainda tem direito à confirmação de saída.
 */
function telefoneDoJid(jid: string): string | null {
	const u = jidDecode(jid)?.user;
	if (!u) return null;
	return toE164BR(u) ?? `+${u}`;
}

export async function abrirSocket(o: OpcoesDoSocket): Promise<SocketVivo> {
	const registrar = o.registrar ?? (() => {});
	await mkdir(o.pasta, { recursive: true, mode: 0o700 });
	const { state, saveCreds } = await useMultiFileAuthState(o.pasta);

	let sock: WASocket | null = null;
	let encerrado = false;
	let espera = ESPERA_INICIAL_MS;

	let aoDesconectar: (d: { codigo: number | null; mensagem: string }) => void = () => {};
	let aoReceber: (m: { de: string; texto: string; quando: Date }) => void = () => {};

	function conectar(): void {
		if (encerrado) return;

		const s = makeWASocket({
			auth: state,
			logger: registroCalado(registrar),
			/**
			 * A clínica vê este nome em "Aparelhos conectados", no celular dela. É
			 * o único lugar onde ela consegue desconectar sozinha, e um aparelho
			 * sem nome reconhecível é um aparelho que ela não desconecta.
			 */
			browser: Browsers.appropriate("Pelevia"),
			/**
			 * Sem histórico. Baixar as conversas antigas da clínica traria
			 * prontuário, foto e conversa de terceiro para dentro deste processo,
			 * para nada: a única coisa que lemos é resposta que chega depois de
			 * conectados.
			 */
			syncFullHistory: false,
			/**
			 * Não marcar presença. Um número que aparece "online" vinte e quatro
			 * horas por dia é o robô se declarando.
			 */
			markOnlineOnConnect: false,
		});
		sock = s;

		s.ev.on("creds.update", saveCreds);

		s.ev.on("connection.update", (u) => {
			if (u.qr) {
				o.aoGerarQr(u.qr, new Date(Date.now() + QR_VIVE_MS));
			}

			if (u.connection === "open") {
				espera = ESPERA_INICIAL_MS;
				o.aoAbrir();
				return;
			}

			if (u.connection !== "close") return;

			const erro = u.lastDisconnect?.error;
			const codigo = erro && "output" in erro ? (erro.output?.statusCode ?? null) : null;
			const mensagem = erro?.message ?? "conexão fechada";

			sock = null;
			o.aoFechar();

			/**
			 * Fechamos nós: não é queda, e não pode entrar na contagem do
			 * detector de banimento. Ele só existe para distinguir internet ruim
			 * de número sendo derrubado, e um `encerrar()` nosso não é nem uma
			 * coisa nem outra.
			 */
			if (encerrado) return;

			/**
			 * O adaptador é avisado **de toda** queda de verdade, inclusive das que
			 * vamos reconectar: é ele que conta as quedas seguidas, e é a contagem
			 * que distingue uma internet ruim de um número sendo derrubado.
			 */
			aoDesconectar({ codigo, mensagem });

			if (codigo === DisconnectReason.loggedOut) {
				registrar("a sessão foi desconectada no celular. Não vou tentar de novo.");
				return;
			}

			registrar(`caiu (${codigo ?? "?"}: ${mensagem}). Tento de novo em ${espera / 1000}s.`);
			setTimeout(conectar, espera);
			espera = Math.min(espera * 2, ESPERA_MAXIMA_MS);
		});

		s.ev.on("messages.upsert", ({ messages, type }) => {
			/** `append` é sincronização de coisa velha. Só `notify` é agora. */
			if (type !== "notify") return;
			for (const m of messages) void talvezEntregar(s, m);
		});
	}

	/**
	 * O que fazer com uma mensagem que chegou.
	 *
	 * Filtra sem dó: grupo, transmissão, canal e mensagem nossa não interessam.
	 * O que importa é conversa de uma pessoa — é de lá que sai o "PARE", e um
	 * "PARE" perdido é uma reclamação na ANPD.
	 */
	async function talvezEntregar(s: WASocket, m: WAMessage): Promise<void> {
		try {
			if (m.key.fromMe) return;
			const remetente = await quemMandou(s, m);
			if (remetente === null) return;

			const conteudo = normalizeMessageContent(m.message);
			const texto = conteudo?.conversation ?? conteudo?.extendedTextMessage?.text;
			if (!texto) return;

			const quando = m.messageTimestamp ? new Date(Number(m.messageTimestamp) * 1000) : new Date();
			aoReceber({ de: remetente, texto, quando });
		} catch (e) {
			registrar(`não consegui ler uma mensagem recebida: ${e instanceof Error ? e.message : e}`);
		}
	}

	/**
	 * O telefone de quem mandou, em E.164.
	 *
	 * Desde a versão 7 o WhatsApp identifica a pessoa por um **LID** em vez do
	 * telefone em parte das conversas. `remoteJidAlt` traz o telefone junto
	 * quando isso acontece; quando não traz, o mapa da própria biblioteca
	 * resolve. Sem os dois caminhos, um "PARE" vindo de uma conversa por LID
	 * chegaria com um identificador que não existe em `clients.phone_e164` e
	 * seria descartado em silêncio.
	 */
	async function quemMandou(s: WASocket, m: WAMessage): Promise<string | null> {
		const jid = m.key.remoteJid ?? undefined;
		if (!jid) return null;
		if (isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)) return null;

		if (isPnUser(jid)) return telefoneDoJid(jid);

		if (isLidUser(jid)) {
			const alt = m.key.remoteJidAlt;
			if (alt && isPnUser(alt)) return telefoneDoJid(alt);
			const pn = await s.signalRepository.lidMapping.getPNForLID(jid);
			return pn ? telefoneDoJid(pn) : null;
		}

		return null;
	}

	conectar();

	return {
		aoDesconectar(fn) {
			aoDesconectar = fn;
		},
		aoReceber(fn) {
			aoReceber = fn;
		},

		async enviarTexto(para, corpo) {
			const s = sock;
			if (s === null) {
				throw new ChannelError("provedor_indisponivel", "O socket não está conectado.", true);
			}

			/**
			 * Confere se o número tem WhatsApp **antes** de mandar.
			 *
			 * `sendMessage` para um número que não existe não estoura: ele
			 * simplesmente não chega. A mensagem seria marcada como enviada e a
			 * cliente nunca receberia nada. Vale a viagem extra — o intervalo entre
			 * envios é de dezenas de segundos de qualquer forma.
			 *
			 * O JID que volta é o **canônico**, e usá-lo resolve de graça o nono
			 * dígito: o WhatsApp sabe qual das duas formas do número é a conta.
			 */
			const achados = await s.onWhatsApp(jidDoTelefone(para));
			const conta = achados?.find((a) => a.exists);
			if (!conta) {
				throw new ChannelError("numero_invalido", `${para} não tem WhatsApp.`);
			}

			const enviada = await s.sendMessage(conta.jid, { text: corpo });
			const id = enviada?.key.id;
			if (!id) {
				throw new ChannelError("provedor_indisponivel", "O envio não devolveu um id.", true);
			}
			return { id };
		},

		async encerrar() {
			encerrado = true;
			/**
			 * `end`, não `logout`: `logout` desconecta o aparelho no celular da
			 * clínica e joga a sessão fora. Parar o processo não pode custar um QR
			 * novo.
			 */
			await sock?.end(undefined);
			sock = null;
		},
	};
}
