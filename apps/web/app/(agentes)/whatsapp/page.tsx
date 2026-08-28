import { comClinica } from "@pelevia/app-kit";
import { limiteDoDia, RAMPA_DE_AQUECIMENTO, TETO_DIARIO } from "@pelevia/core";
import { lerCanais, lerSaidas } from "@pelevia/tenancy";
import { estadoDaOficina } from "../estado";
import { Oficial, PorQr } from "./conectar";
import { LerOQr } from "./qr";
import { QuemAtende } from "./quem-atende";
import { TEXTO_DE_RISCO, VERSAO_DO_TEXTO_DE_RISCO } from "./texto-de-risco";

export const metadata = { title: "WhatsApp · Agentes · Pelevia" };

const ESTADO: Record<string, string> = {
	disconnected: "desconectado",
	connecting: "conectando",
	connected: "conectado",
	suspended: "suspenso",
	banned: "bloqueado pelo WhatsApp",
};

/**
 * Por onde a clínica fala, e quem responde por ela.
 *
 * O canal é da clínica inteira, e não de um agente: o motor noturno sai pelo
 * mesmo número, com a mesma rampa e a mesma lista de quem pediu para sair. É
 * por isso que a escolha de quem atende mora aqui, fora das seções de cada
 * agente — e por isso não existe uma segunda tela de canais só para o motor,
 * que seria a mesma coisa mostrada duas vezes, com uma delas sempre
 * desatualizada na cabeça de quem lê.
 */
export default async function WhatsApp() {
	const { frota } = await estadoDaOficina();

	/**
	 * A tabela abre a **sua** transação, sob `clinic.settings`, e relê os canais
	 * de propósito: o casco mostra "conectado ou não" a quem tem `agents.read`, e
	 * o número, o aceite de risco e a rampa são de quem cuida da configuração da
	 * clínica. Reusar a leitura do casco aqui seria escapar dessa permissão por
	 * um atalho de desempenho.
	 */
	const { canais, saidas } = await comClinica("clinic.settings", async (tx) => ({
		canais: await lerCanais(tx),
		saidas: await lerSaidas(tx, 30),
	}));

	/**
	 * Canal de QR que ainda não abriu. `suspended` e `banned` ficam de fora de
	 * propósito: mostrar um QR para um número banido convidaria a tentar de novo,
	 * e tentar de novo é o que confirma o banimento.
	 */
	const esperandoQr = canais.filter(
		(c) =>
			c.especie === "whatsapp_qr" && (c.estado === "connecting" || c.estado === "disconnected"),
	);

	return (
		<>
			<div className="max-w-[880px]">
				<QuemAtende
					frota={frota.map((a) => ({
						id: a.id,
						nome: a.nome,
						ligado: a.ligado,
						atendeCanal: a.atendeCanal,
					}))}
					conectado={canais.some((c) => c.estado === "connected")}
				/>
			</div>

			<p className="text-body-sm text-ink-body mt-section max-w-[62ch]">
				Por onde a mensagem sai. O canal oficial cobra por conversa e não é bloqueado por volume; o
				QR Code é sem custo e pode custar o número. Os dois respeitam a mesma lista de quem pediu
				para sair — e o motor noturno usa o mesmo canal.
			</p>

			<h2 className="text-display-sm font-medium text-ink mt-lg mb-md">Conectados</h2>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className="text-left text-micro text-muted font-medium py-sm">Número</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Como</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Situação</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Hoje</th>
					</tr>
				</thead>
				<tbody>
					{canais.map((c) => {
						const limite = c.especie === "whatsapp_qr" ? limiteDoDia(c.diasDeVida ?? 0) : null;
						return (
							<tr key={c.id} className="border-b border-hairline-soft align-top">
								<td className="py-md text-caption-sm text-ink tabular-nums whitespace-nowrap">
									{c.telefone}
								</td>
								<td className="py-md text-caption-sm text-ink-body">
									{c.especie === "whatsapp_qr" ? "QR Code" : "oficial"}
									{c.riscoAceitoEm ? (
										<span className="block text-micro text-muted">
											risco aceito em {c.riscoAceitoEm.toLocaleDateString("pt-BR")} · aviso v
											{c.versaoDoTextoAceito}
										</span>
									) : null}
								</td>
								<td className="py-md text-caption-sm text-ink-body">
									{ESTADO[c.estado] ?? c.estado}
									{c.detalhe ? (
										<span className="block text-micro text-muted max-w-[38ch]">{c.detalhe}</span>
									) : null}
								</td>
								{/*
								  A conta aparece inteira: quantas saíram, de quantas cabem, e
								  por quê. "Limite atingido" sem o número vira suporte.
								*/}
								<td className="py-md text-caption-sm text-ink-body tabular-nums whitespace-nowrap">
									{limite === null ? (
										`${c.enviadasHoje} enviadas`
									) : (
										<>
											{c.enviadasHoje} de {limite}
											<span className="block text-micro text-muted">
												{(c.diasDeVida ?? 0) < RAMPA_DE_AQUECIMENTO.length
													? `dia ${(c.diasDeVida ?? 0) + 1} de aquecimento`
													: `teto de ${TETO_DIARIO} por dia`}
											</span>
										</>
									)}
								</td>
							</tr>
						);
					})}
					{canais.length === 0 ? (
						<tr>
							<td colSpan={4} className="h-row-roomy text-body-sm text-muted">
								Nenhum canal conectado. Nada sai enquanto não houver um.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>

			{/*
			  O QR aparece **acima** do formulário de conectar, e só para o canal que
			  está esperando. Quem cadastrou o número há um minuto está com o celular
			  na mão; fazer essa pessoa rolar a página até o fim para achar o código
			  é o tipo de detalhe que faz alguém desistir no meio.
			*/}
			{esperandoQr.map((c) => (
				<div key={c.id} className="mt-section">
					<LerOQr canalId={c.id} telefone={c.telefone} />
				</div>
			))}

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Conectar</h2>
			<div className="flex flex-wrap gap-lg items-start">
				<Oficial />
				<PorQr texto={TEXTO_DE_RISCO} versao={VERSAO_DO_TEXTO_DE_RISCO} />
			</div>

			<h2 className="text-display-sm font-medium text-ink mt-section mb-md">Pediram para sair</h2>
			<p className="text-body-sm text-ink-body max-w-[62ch] mb-md">
				Quem está aqui não recebe mais nada — nem oferta, nem lembrete, nem mensagem automática. É
				para sempre: não existe botão para reativar, e o banco recusa se alguém tentar.
			</p>
			<table className="w-full border-collapse max-w-[860px]">
				<thead>
					<tr className="border-b border-hairline">
						<th className="text-left text-micro text-muted font-medium py-sm">Cliente</th>
						<th className="text-left text-micro text-muted font-medium py-sm">Quando</th>
						<th className="text-left text-micro text-muted font-medium py-sm">O que escreveu</th>
					</tr>
				</thead>
				<tbody>
					{saidas.map((s) => (
						<tr
							key={`${s.clientId}-${s.quando.getTime()}`}
							className="border-b border-hairline-soft"
						>
							<td className="py-md text-caption-sm text-ink">{s.cliente}</td>
							<td className="py-md text-caption-sm text-muted tabular-nums whitespace-nowrap">
								{s.quando.toLocaleDateString("pt-BR")}
							</td>
							<td className="py-md text-caption-sm text-ink-body max-w-[42ch]">{s.corpo}</td>
						</tr>
					))}
					{saidas.length === 0 ? (
						<tr>
							<td colSpan={3} className="h-row-roomy text-body-sm text-muted">
								Ninguém pediu para sair.
							</td>
						</tr>
					) : null}
				</tbody>
			</table>
		</>
	);
}
