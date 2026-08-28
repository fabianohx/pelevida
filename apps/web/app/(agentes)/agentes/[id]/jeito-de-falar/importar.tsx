"use client";

import { MAX_BYTES_DO_PACOTE, MAX_CONVERSAS_NO_PACOTE } from "@pelevia/core/browser";
import { useState, useTransition } from "react";
import {
	type AutorDoArquivo,
	abrirPacote,
	gerarPrevia,
	importar,
	type ParNaPrevia,
} from "./actions";

/**
 * Subir conversas do WhatsApp e ver o que elas viram antes de gravar.
 *
 * Três etapas, e a do meio é a que faz a coisa ser confiável: **a prévia
 * anonimizada**. A dona precisa ver o telefone virar marcador com os próprios
 * olhos; sem isso, importar a conversa das clientes dela é um ato de fé.
 *
 * Aceita o `.zip` que o celular exporta, com várias conversas dentro, e também o
 * `.txt` solto de quem já descompactou. O zip é aberto **no servidor**, e só o
 * texto volta: as mídias não são lidas nem devolvidas. Nada é gravado em disco,
 * nem aqui nem lá — o material morre com o request.
 *
 * Um detalhe que parece de tela e é de produto: **quem é a clínica se escolhe
 * uma vez, para o pacote inteiro**. É sempre a mesma atendente, e perguntar por
 * conversa transformaria vinte arquivos em vinte perguntas iguais.
 */

interface Conversa {
	nome: string;
	texto: string;
}

const BOTAO =
	"rounded-md bg-primary px-lg py-md text-body-sm font-medium text-on-primary disabled:opacity-60";

export function Importar({
	agentId,
	lerAutores,
}: {
	agentId: string;
	lerAutores: (textos: string[]) => Promise<AutorDoArquivo[]>;
}) {
	const [conversas, setConversas] = useState<Conversa[]>([]);
	const [autores, setAutores] = useState<AutorDoArquivo[]>([]);
	const [clinica, setClinica] = useState("");
	const [previa, setPrevia] = useState<ParNaPrevia[] | null>(null);
	const [descartes, setDescartes] = useState({ sensivel: 0, dadoPessoal: 0, curtos: 0 });
	const [semAtendente, setSemAtendente] = useState(0);
	const [arrastando, setArrastando] = useState(false);
	const [recado, setRecado] = useState("");
	const [ocupado, comecar] = useTransition();

	function limpar() {
		setPrevia(null);
		setConversas([]);
		setAutores([]);
		setClinica("");
		setSemAtendente(0);
	}

	/**
	 * Lê tudo que foi solto de uma vez.
	 *
	 * Zip, txt, ou os dois misturados — e vários de cada. Exportar do WhatsApp é
	 * uma conversa por arquivo, então quem tem vinte conversas tem vinte arquivos;
	 * pedir um por vez transformaria a tarefa em vinte tarefas, que é onde alguém
	 * desiste.
	 *
	 * O teto de conversas vale para o **total**, não por arquivo. Ele existe
	 * porque a destilação chama o modelo por lote, e um número sem teto é uma
	 * conta sem teto.
	 */
	function aoEscolherArquivos(escolhidos: readonly File[]) {
		if (escolhidos.length === 0) return;

		const grandes = escolhidos.filter((f) => f.size > MAX_BYTES_DO_PACOTE);
		if (grandes.length > 0) {
			setRecado(`${grandes[0]?.name} é grande demais. Exporte sem as mídias.`);
			return;
		}

		setRecado("");
		limpar();

		comecar(async () => {
			const lista: Conversa[] = [];
			const ruins: string[] = [];

			for (const f of escolhidos) {
				if (f.name.toLowerCase().endsWith(".zip")) {
					const form = new FormData();
					form.set("pacote", f);
					const r = await abrirPacote(form);
					if (r.erro) {
						ruins.push(f.name);
						continue;
					}
					/**
					 * O nome do arquivo entra no da conversa. Dois zips exportados no
					 * mesmo dia trazem `_chat.txt` os dois, e sem o prefixo a lista
					 * mostraria a mesma linha duas vezes.
					 */
					lista.push(...r.conversas.map((c) => ({ ...c, nome: `${f.name} · ${c.nome}` })));
				} else {
					lista.push({ nome: f.name, texto: await f.text() });
				}
			}

			const cortadas = lista.length > MAX_CONVERSAS_NO_PACOTE;
			const usadas = lista.slice(0, MAX_CONVERSAS_NO_PACOTE);
			const achados = await lerAutores(usadas.map((c) => c.texto));

			setConversas(usadas);
			setAutores(achados);

			const avisos: string[] = [];
			if (ruins.length > 0) avisos.push(`Não consegui abrir: ${ruins.join(", ")}.`);
			if (cortadas) avisos.push(`Só as ${MAX_CONVERSAS_NO_PACOTE} primeiras conversas entraram.`);
			if (achados.length === 0) {
				avisos.push("Não reconheci nenhuma conversa. Os arquivos são o export do WhatsApp?");
			}
			setRecado(avisos.join(" "));
		});
	}

	function verPrevia() {
		comecar(async () => {
			const r = await gerarPrevia(conversas, clinica);
			if (r.erro) {
				setRecado(r.erro);
				return;
			}
			setPrevia(r.pares);
			setDescartes(r.descartados);
			setSemAtendente(r.semAtendente);
			setRecado("");
		});
	}

	function gravar() {
		if (!previa) return;
		comecar(async () => {
			const r = await importar(agentId, previa);
			setRecado(r.erro ?? r.feito ?? "");
			if (r.feito) limpar();
		});
	}

	return (
		<section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg">
			<div className="flex flex-col gap-xs">
				<h2 className="m-0 text-body-sm font-medium">Trazer conversas do WhatsApp</h2>
				<p className="m-0 text-caption-sm text-muted">
					No WhatsApp: abra a conversa, toque no nome, <strong>Exportar conversa</strong>, sem
					mídia. Suba os <strong>.zip</strong> como vieram, todos de uma vez — até 20 conversas.
					Nada fica guardado: delas saem só os pares de pergunta e resposta, já sem nome e sem
					telefone.
				</p>
			</div>

			{/*
			 * A zona é um `label` com o input escondido dentro, e não uma `div` com
			 * `onClick`. Assim clicar, tabular e apertar espaço funcionam de graça —
			 * o navegador já sabe fazer isso com um label, e uma div que abre um
			 * seletor de arquivo é um botão que o teclado não alcança.
			 */}
			<label
				onDragOver={(e) => {
					e.preventDefault();
					setArrastando(true);
				}}
				onDragLeave={() => setArrastando(false)}
				onDrop={(e) => {
					e.preventDefault();
					setArrastando(false);
					aoEscolherArquivos([...e.dataTransfer.files]);
				}}
				className={`flex cursor-pointer flex-col items-center gap-xs rounded-md border border-dashed px-lg py-xl text-center transition-colors ${
					arrastando ? "border-primary bg-surface-soft" : "border-hairline"
				}`}
			>
				<input
					type="file"
					multiple
					accept=".zip,.txt,application/zip,text/plain"
					onChange={(e) => aoEscolherArquivos([...(e.target.files ?? [])])}
					className="sr-only"
				/>
				<span className="text-body-sm font-medium text-ink">
					{ocupado ? "Lendo os arquivos…" : "Arraste as conversas aqui"}
				</span>
				<span className="text-caption-sm text-muted">
					ou clique para escolher — vários de uma vez, .zip ou .txt
				</span>
			</label>

			{conversas.length > 0 && (
				<div className="flex flex-col gap-xs">
					<p className="m-0 text-caption-sm text-muted">
						{conversas.length} {conversas.length === 1 ? "conversa lida" : "conversas lidas"}.
					</p>
					{/*
					 * A lista dos nomes existe para a dona conferir que subiu o que
					 * queria — com vários arquivos de uma vez, um zip esquecido passa
					 * despercebido se a tela só disser um número.
					 */}
					<ul className="m-0 flex list-none flex-col gap-0 p-0">
						{conversas.map((c) => (
							<li key={c.nome} className="text-caption-sm text-muted">
								{c.nome}
							</li>
						))}
					</ul>
				</div>
			)}

			{autores.length > 0 && (
				<div className="flex flex-col gap-xs">
					<span className="text-caption-sm text-muted">
						{/*
						 * O arquivo não diz qual lado é a clínica. Escolher errado
						 * ensinaria o agente a falar como a cliente — e o resultado
						 * ainda seria português razoável, então ninguém notaria.
						 */}
						Qual desses é a clínica?
					</span>
					{autores.map((a) => (
						<label key={a.nome} className="flex items-start gap-sm text-body-sm">
							<input
								type="radio"
								name="clinica"
								checked={clinica === a.nome}
								onChange={() => setClinica(a.nome)}
								className="mt-[3px]"
							/>
							<span>
								{a.nome}
								<span className="block text-caption-sm text-muted">
									{a.mensagens} mensagens · “{a.amostra}”
								</span>
							</span>
						</label>
					))}

					<div>
						<button
							type="button"
							onClick={verPrevia}
							disabled={ocupado || !clinica}
							className={`mt-sm ${BOTAO}`}
						>
							{ocupado ? "Lendo…" : "Ver o que vai entrar"}
						</button>
					</div>
				</div>
			)}

			{previa && (
				<div className="flex flex-col gap-sm">
					<p className="m-0 text-caption-sm text-muted">
						{previa.length} {previa.length === 1 ? "par" : "pares"} prontos. Descartados:{" "}
						{descartes.sensivel} por assunto sensível, {descartes.dadoPessoal} por dado pessoal,{" "}
						{descartes.curtos} curtos ou longos demais.
						{semAtendente > 0 &&
							` ${semAtendente} ${semAtendente === 1 ? "conversa não tinha" : "conversas não tinham"} essa atendente.`}
					</p>

					<ul className="m-0 flex max-h-[340px] list-none flex-col gap-sm overflow-y-auto p-0">
						{previa.slice(0, 40).map((p, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: prévia imutável
							<li key={i} className="rounded-sm border border-hairline p-md">
								<p className="m-0 text-caption-sm text-muted">{p.pergunta}</p>
								<p className="m-0 mt-xs text-body-sm">{p.resposta}</p>
							</li>
						))}
					</ul>

					<div>
						<button
							type="button"
							onClick={gravar}
							disabled={ocupado || previa.length === 0}
							className={BOTAO}
						>
							{ocupado ? "Guardando…" : `Importar ${previa.length}`}
						</button>
					</div>
				</div>
			)}

			{recado && (
				<p role="status" className="m-0 text-caption-sm text-muted">
					{recado}
				</p>
			)}
		</section>
	);
}
