import { INTERVALO_MAX_MS, INTERVALO_MIN_MS } from "@pelevia/core";
import { ChannelError } from "@pelevia/ports";
import { describe, expect, it } from "vitest";
import { type OpcoesDoQr, type Relogio, type SocketDoQr, whatsappQr } from "./index";

/** Um relógio que anda só quando o teste manda, e conta o quanto dormiu. */
function relogioFalso(inicio = new Date("2026-08-22T14:00:00Z")) {
	let agora = inicio.getTime();
	const sonos: number[] = [];
	const r: Relogio = {
		agora: () => new Date(agora),
		esperar: async (ms) => {
			sonos.push(ms);
			agora += ms;
		},
	};
	return { relogio: r, sonos, avancar: (ms: number) => (agora += ms) };
}

function socketFalso(enviar?: (para: string, corpo: string) => Promise<{ id: string }>) {
	const enviadas: Array<{ para: string; corpo: string }> = [];
	let desconectar: ((d: { codigo: number | null; mensagem: string }) => void) | null = null;
	let receber: ((m: { de: string; texto: string; quando: Date }) => void) | null = null;
	const socket: SocketDoQr = {
		enviarTexto: async (para, corpo) => {
			enviadas.push({ para, corpo });
			return enviar ? enviar(para, corpo) : { id: `id-${enviadas.length}` };
		},
		aoDesconectar: (fn) => {
			desconectar = fn;
		},
		aoReceber: (fn) => {
			receber = fn;
		},
	};
	return {
		socket,
		enviadas,
		desconectar: (d: { codigo: number | null; mensagem: string }) => desconectar?.(d),
		receber: (m: { de: string; texto: string; quando: Date }) => receber?.(m),
	};
}

const mensagem = {
	para: "+5562999990000",
	corpo: "Oi, Marina.",
	template: null,
	referencia: "ref-1",
};

function montar(o: Partial<OpcoesDoQr> & Pick<OpcoesDoQr, "socket">) {
	const suspensoes: Array<{ banimento: boolean; paraAClinica: string; paraNos: string | null }> =
		[];
	const canal = whatsappQr({
		numero: "+5562988880000",
		estado: () => ({
			especie: "whatsapp_qr",
			diasDeVida: 30,
			enviadasHoje: 0,
			suspenso: false,
			riscoAceitoEm: new Date("2026-08-01T00:00:00Z"),
		}),
		aoSuspender: (m) => suspensoes.push(m),
		sorteio: () => 0.5,
		...o,
	});
	return { canal, suspensoes };
}

describe("aceite de risco", () => {
	/**
	 * Sem aceite, nem uma mensagem. O `check` do banco já recusa a linha; esta é
	 * a segunda barreira, e ela existe porque o custo do erro é um número que
	 * não volta.
	 */
	it("recusa envio sem aceite de risco", async () => {
		const s = socketFalso();
		const { canal } = montar({
			socket: s.socket,
			estado: () => ({
				especie: "whatsapp_qr",
				diasDeVida: 30,
				enviadasHoje: 0,
				suspenso: false,
				riscoAceitoEm: null,
			}),
		});

		await expect(canal.enviar(mensagem)).rejects.toMatchObject({ motivo: "canal_suspenso" });
		expect(s.enviadas).toHaveLength(0);
	});
});

describe("rampa de aquecimento", () => {
	/** Número novo mandando 200 no primeiro dia é banido no primeiro dia. */
	it("para no limite do dia e não toca no socket", async () => {
		const s = socketFalso();
		const { canal } = montar({
			socket: s.socket,
			estado: () => ({
				especie: "whatsapp_qr",
				diasDeVida: 0,
				enviadasHoje: 10,
				suspenso: false,
				riscoAceitoEm: new Date(),
			}),
		});

		const erro = (await canal.enviar(mensagem).catch((e) => e)) as ChannelError;
		expect(erro.motivo).toBe("ritmo_rapido_demais");
		expect(erro.temporario).toBe(true);
		expect(s.enviadas).toHaveLength(0);
	});

	it("deixa passar dentro do limite do dia", async () => {
		const s = socketFalso();
		const { canal } = montar({
			socket: s.socket,
			estado: () => ({
				especie: "whatsapp_qr",
				diasDeVida: 0,
				enviadasHoje: 9,
				suspenso: false,
				riscoAceitoEm: new Date(),
			}),
		});

		await expect(canal.enviar(mensagem)).resolves.toMatchObject({ referencia: "ref-1" });
	});
});

describe("intervalo entre envios", () => {
	/**
	 * O intervalo é respeitado **dormindo**, não recusando: recusar empurraria o
	 * problema para quem chama, e quem chama resolveria com um laço apertado.
	 */
	it("dorme antes do segundo envio em vez de recusar", async () => {
		const s = socketFalso();
		const { relogio, sonos } = relogioFalso();
		const { canal } = montar({ socket: s.socket, relogio, sorteio: () => 0.5 });

		await canal.enviar(mensagem);
		await canal.enviar({ ...mensagem, referencia: "ref-2" });

		expect(s.enviadas).toHaveLength(2);
		expect(sonos).toHaveLength(1);
		expect(sonos[0]).toBeGreaterThanOrEqual(INTERVALO_MIN_MS);
		expect(sonos[0]).toBeLessThanOrEqual(INTERVALO_MAX_MS);
	});

	/** Cadência exata é a assinatura mais óbvia de robô. */
	it("varia o intervalo com o sorteio", async () => {
		const sorteios = [0.0, 1.0, 0.25];
		let i = 0;
		const s = socketFalso();
		const { relogio, sonos } = relogioFalso();
		const { canal } = montar({
			socket: s.socket,
			relogio,
			sorteio: () => sorteios[i++ % sorteios.length] as number,
		});

		await canal.enviar(mensagem);
		await canal.enviar({ ...mensagem, referencia: "2" });
		await canal.enviar({ ...mensagem, referencia: "3" });
		await canal.enviar({ ...mensagem, referencia: "4" });

		expect(new Set(sonos).size).toBeGreaterThan(1);
	});

	it("não dorme se o tempo já passou sozinho", async () => {
		const s = socketFalso();
		const { relogio, sonos, avancar } = relogioFalso();
		const { canal } = montar({ socket: s.socket, relogio });

		await canal.enviar(mensagem);
		avancar(INTERVALO_MAX_MS + 1_000);
		await canal.enviar({ ...mensagem, referencia: "ref-2" });

		expect(sonos).toHaveLength(0);
	});
});

describe("detecção de banimento", () => {
	/**
	 * A frase para a clínica não promete recuperação, e a nossa carrega o
	 * código. São públicos diferentes: uma decide o que fazer com o número hoje,
	 * a outra investiga se a rampa está errada.
	 */
	it("suspende com duas mensagens diferentes quando o socket cai com 401", () => {
		const s = socketFalso();
		const { suspensoes } = montar({ socket: s.socket });

		s.desconectar({ codigo: 401, mensagem: "logged out" });

		expect(suspensoes).toHaveLength(1);
		expect(suspensoes[0]?.banimento).toBe(true);
		expect(suspensoes[0]?.paraAClinica).not.toMatch(/reconect|tentar de novo/i);
		expect(suspensoes[0]?.paraNos).toMatch(/401/);
	});

	it("não suspende na primeira queda comum", () => {
		const s = socketFalso();
		const { suspensoes } = montar({ socket: s.socket });

		s.desconectar({ codigo: 408, mensagem: "timeout" });

		expect(suspensoes).toHaveLength(0);
	});

	it("para de tentar depois de quedas seguidas", () => {
		const s = socketFalso();
		const { suspensoes } = montar({ socket: s.socket });

		s.desconectar({ codigo: 408, mensagem: "timeout" });
		s.desconectar({ codigo: 408, mensagem: "timeout" });
		s.desconectar({ codigo: 408, mensagem: "timeout" });

		expect(suspensoes).toHaveLength(1);
		expect(suspensoes[0]?.banimento).toBe(false);
	});

	it("envio que passa zera a contagem de quedas", async () => {
		const s = socketFalso();
		const { relogio } = relogioFalso();
		const { canal, suspensoes } = montar({ socket: s.socket, relogio });

		s.desconectar({ codigo: 408, mensagem: "timeout" });
		s.desconectar({ codigo: 408, mensagem: "timeout" });
		await canal.enviar(mensagem);
		s.desconectar({ codigo: 408, mensagem: "timeout" });

		expect(suspensoes).toHaveLength(0);
	});

	it("banimento no meio de um envio suspende e erra como banido", async () => {
		const s = socketFalso(async () => {
			throw new Error("Connection Failure: 403 forbidden");
		});
		const { canal, suspensoes } = montar({ socket: s.socket });

		await expect(canal.enviar(mensagem)).rejects.toMatchObject({ motivo: "banido" });
		expect(suspensoes[0]?.banimento).toBe(true);
	});

	it("falha comum de envio é temporária, não banimento", async () => {
		const s = socketFalso(async () => {
			throw new Error("socket hang up");
		});
		const { canal, suspensoes } = montar({ socket: s.socket });

		const erro = (await canal.enviar(mensagem).catch((e) => e)) as ChannelError;
		expect(erro.motivo).toBe("provedor_indisponivel");
		expect(erro.temporario).toBe(true);
		expect(suspensoes).toHaveLength(0);
	});

	/**
	 * O socket sabe coisas que este adaptador não consegue ler numa mensagem de
	 * erro. A principal é número que não tem WhatsApp: `sendMessage` para um
	 * número inexistente não estoura, e é o socket que confere antes.
	 *
	 * Se a recusa dele fosse reembalada como "provedor indisponível" — que é
	 * temporário — a mensagem voltaria para a fila e o remetente tentaria de
	 * novo, para sempre, contra um número que nunca vai receber.
	 */
	it("recusa definitiva do socket passa direto e continua definitiva", async () => {
		const s = socketFalso(async () => {
			throw new ChannelError("numero_invalido", "+5562999990000 não tem WhatsApp.");
		});
		const { canal, suspensoes } = montar({ socket: s.socket });

		const erro = (await canal.enviar(mensagem).catch((e) => e)) as ChannelError;
		expect(erro.motivo).toBe("numero_invalido");
		expect(erro.temporario).toBe(false);
		expect(suspensoes).toHaveLength(0);
	});

	it("banimento anunciado pelo socket ainda suspende o canal", async () => {
		const s = socketFalso(async () => {
			throw new ChannelError("banido", "O WhatsApp desconectou este número.");
		});
		const { canal, suspensoes } = montar({ socket: s.socket });

		await expect(canal.enviar(mensagem)).rejects.toMatchObject({ motivo: "banido" });
		expect(suspensoes[0]?.banimento).toBe(true);
	});
});

describe("mensagem recebida", () => {
	/**
	 * O evento sai no **mesmo formato** do canal oficial. É o que permite que
	 * "PARE" seja tratado pela mesma função nos dois caminhos — dois formatos
	 * dariam dois tratamentos, e o que divergisse seria o que deixa alguém
	 * pedindo para sair e continuando a receber.
	 */
	it("vira um evento igual ao do canal oficial", () => {
		const s = socketFalso();
		const recebidos: unknown[] = [];
		montar({ socket: s.socket, aoReceber: (e) => recebidos.push(e) });

		s.receber({ de: "+5562999990000", texto: "PARE", quando: new Date("2026-08-22T14:00:00Z") });

		expect(recebidos[0]).toMatchObject({
			tipo: "replied",
			destino: "+5562988880000",
			de: "+5562999990000",
			texto: "PARE",
		});
	});
});

/**
 * O canal por QR não recebe webhook — o socket empurra os eventos. Devolver
 * `null` é o que impede alguém de apontar o endpoint da Meta para cá.
 */
describe("webhook", () => {
	it("não existe", () => {
		const s = socketFalso();
		const { canal } = montar({ socket: s.socket });
		expect(canal.lerWebhook("{}", {})).toBeNull();
	});
});
