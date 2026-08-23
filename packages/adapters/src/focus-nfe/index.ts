import { createHmac, timingSafeEqual } from "node:crypto";
import type { NfseProvider, NotaEmitida, PedidoDeNota, SituacaoDaNota } from "@pelevia/ports";
import { NfseError } from "@pelevia/ports";

/**
 * Focus NFe: emissão de NFS-e em mais de três mil municípios.
 *
 * O transporte é injetado, como nos outros adaptadores. Teste que precisa de
 * rede é teste que não roda no CI e por isso não roda nunca.
 *
 * **Nada aqui espera a prefeitura.** `emitir` faz um POST e volta com
 * `processando`; o desfecho chega por webhook ou por consulta. Amarrar a venda
 * a esse tempo é o que a Task 25 existe para impedir.
 */

export type Transporte = (
	url: string,
	init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export interface OpcoesDoFocus {
	token: string;
	webhookSecret: string;
	/** `homologacao` até a prefeitura da clínica estar conferida. */
	ambiente?: "producao" | "homologacao";
	baseUrl?: string;
	transporte?: Transporte;
}

const URLS = {
	producao: "https://api.focusnfe.com.br",
	homologacao: "https://homologacao.focusnfe.com.br",
} as const;

const SITUACOES: Record<string, SituacaoDaNota> = {
	processando_autorizacao: "processando",
	autorizado: "autorizada",
	cancelado: "cancelada",
	erro_autorizacao: "recusada",
};

/**
 * Erros da prefeitura que não melhoram tentando de novo.
 *
 * A lista é curta de propósito: na dúvida, o erro é temporário. Marcar como
 * definitivo o que era instabilidade deixa uma nota sem emitir para sempre; o
 * contrário só gasta algumas tentativas.
 */
const DEFINITIVOS = /cnae|inscri[çc][ãa]o|munic[íi]pio n[ãa]o|regime|al[íi]quota|cpf|cnpj/i;

export function focusNfe(opts: OpcoesDoFocus): NfseProvider {
	const base = opts.baseUrl ?? URLS[opts.ambiente ?? "homologacao"];
	const http: Transporte =
		opts.transporte ??
		(async (url, init) => {
			const r = await fetch(url, init);
			return { status: r.status, json: () => r.json() };
		});

	/** O Focus autentica por Basic com o token no usuário e a senha vazia. */
	const auth = `Basic ${Buffer.from(`${opts.token}:`).toString("base64")}`;

	async function chamar(
		caminho: string,
		method: string,
		corpo?: unknown,
	): Promise<{ status: number; dados: unknown }> {
		const r = await http(`${base}${caminho}`, {
			method,
			headers: { authorization: auth, "content-type": "application/json" },
			body: corpo === undefined ? undefined : JSON.stringify(corpo),
		});

		if (r.status === 401 || r.status === 403) {
			throw new NfseError("configuracao_invalida", "O token do Focus NFe não foi aceito.");
		}
		if (r.status >= 500 || r.status === 429) {
			/** Instabilidade e limite de taxa são a mesma coisa para quem espera. */
			throw new NfseError("prefeitura_indisponivel", "O emissor está indisponível.", true);
		}

		let dados: unknown = null;
		try {
			dados = await r.json();
		} catch {
			dados = null;
		}
		return { status: r.status, dados };
	}

	function traduzir(referencia: string, dados: unknown): NotaEmitida {
		const d = (dados ?? {}) as {
			status?: string;
			numero?: string;
			codigo_verificacao?: string;
			url?: string;
			caminho_xml_nota_fiscal?: string;
			erros?: Array<{ mensagem?: string }>;
			mensagem?: string;
			ref?: string;
		};

		return {
			referencia: d.ref ?? referencia,
			situacao: SITUACOES[d.status ?? ""] ?? "processando",
			providerId: d.ref ?? null,
			numero: d.numero ?? null,
			codigoVerificacao: d.codigo_verificacao ?? null,
			url: d.url ?? null,
			xml: d.caminho_xml_nota_fiscal ?? null,
			motivo: d.erros?.[0]?.mensagem ?? d.mensagem ?? null,
		};
	}

	return {
		provider: "focus_nfe",

		async emitir(p: PedidoDeNota): Promise<NotaEmitida> {
			const { status, dados } = await chamar(
				`/v2/nfse?ref=${encodeURIComponent(p.referencia)}`,
				"POST",
				{
					servico: {
						/** O Focus fala em reais; o resto do sistema, em centavos. */
						valor_servicos: p.valorCents / 100,
						discriminacao: p.descricao,
						item_lista_servico: p.itemListaServico,
					},
					tomador: {
						razao_social: p.tomador.nome,
						cpf: p.tomador.cpfCnpj ?? undefined,
						email: p.tomador.email ?? undefined,
					},
				},
			);

			/**
			 * 422 é recusa de conteúdo. A mensagem decide se vale insistir: CNAE
			 * errado não melhora, prefeitura instável melhora.
			 */
			if (status === 422 || status === 400) {
				const traduzida = traduzir(p.referencia, dados);
				const motivo = traduzida.motivo ?? "Dados recusados pela prefeitura.";
				throw new NfseError(
					DEFINITIVOS.test(motivo) ? "dados_invalidos" : "prefeitura_indisponivel",
					motivo,
					!DEFINITIVOS.test(motivo),
				);
			}

			return traduzir(p.referencia, dados);
		},

		async consultar(referencia) {
			const { status, dados } = await chamar(`/v2/nfse/${encodeURIComponent(referencia)}`, "GET");
			if (status === 404) return null;
			return traduzir(referencia, dados);
		},

		async cancelar(referencia, justificativa) {
			await chamar(`/v2/nfse/${encodeURIComponent(referencia)}`, "DELETE", {
				justificativa,
			});
		},

		/**
		 * A assinatura é conferida antes de tudo, como no Asaas e pelo mesmo
		 * motivo: corpo não verificado que vira consulta a `external_refs` é um
		 * oráculo de existência de clínica.
		 */
		lerWebhook(corpo, cabecalhos): NotaEmitida | null {
			const recebida = cabecalhos["x-focus-signature"] ?? cabecalhos["X-Focus-Signature"];
			if (!recebida || opts.webhookSecret === "") return null;

			const esperada = createHmac("sha256", opts.webhookSecret).update(corpo, "utf8").digest("hex");
			const a = Buffer.from(recebida, "utf8");
			const b = Buffer.from(esperada, "utf8");
			if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

			let dados: { ref?: string };
			try {
				dados = JSON.parse(corpo);
			} catch {
				return null;
			}
			if (!dados.ref) return null;
			return traduzir(dados.ref, dados);
		},
	};
}
