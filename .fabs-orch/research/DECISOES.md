# Decisões travadas — Fase 1 (BRAINSTORMER)

Data: 2026-08-20

| # | Decisão | Escolha | Nota |
|---|---|---|---|
| 1 | Modelo de negócio | SaaS multi-clínica (produto para vender) | Multi-tenant desde o dia 1 |
| 2 | Escopo da IA | Todas as 4 frentes: marketing autônomo, interface conversacional, apoio clínico, análise de números | Ver ressalva sobre interface conversacional abaixo |
| 3 | Stack | Next.js + React + Postgres | — |
| 4 | Nicho de entrada | Estética avançada / harmonização | Ticket alto, prontuário relevante, mercado que o fundador conhece |
| 5 | MVP | "Tudo em fases, MVP maior": Agenda + Cadastros + Vendas + Financeiro básico antes de ligar na clínica | |
| 6 | Assinatura de documentos | Aceite eletrônico próprio (sem ZapSign/Clicksign) | Validado juridicamente: MP 2.200-2 art.10 §2º + Lei 14.063/2020; STJ (3ª Turma) reconhece assinatura fora da ICP-Brasil. Exige trilha de evidências forte. |
| 7 | WhatsApp | **Dois adaptadores**: API oficial (Meta Cloud API via BSP) e não-oficial (QR/Baileys). A clínica escolhe no onboarding. | Escolher QR exige aceite de risco registrado. Uma única porta `MessagingChannel` no código. |

## Ressalva registrada na decisão 2

Pesquisa de UX (Attio, Folk, Day.ai, Twenty, Clay, Linear) indica que **chat como interface principal de operação não venceu** em nenhum CRM sério de 2026. O padrão vencedor é IA embutida no dado + automação em background + resultado aparecendo na UI estruturada. Attio, o CRM mais "AI-native" do mercado, deliberadamente NÃO oferece consulta em linguagem natural.

Implicação: manter a interface conversacional no escopo, mas como **camada secundária** (pergunta pontual sobre dados já estruturados), nunca como forma primária de criar/editar registro.

## Ressalva registrada na decisão 7

Meta intensificou banimento de conexões não-oficiais em 2026 (estimativa de mercado: 40–60% das contas afetadas no Q1/2026, ban definitivo, sem recurso efetivo). O próprio Belle Software tem caso público de cliente com WhatsApp banido permanentemente por causa da integração deles. Por isso: aviso explícito + aceite registrado ao escolher o QR.

---

## Decisões adicionais (segunda rodada)

| # | Decisão | Escolha |
|---|---|---|
| 8 | Nome / codinome | **PELEVIA** — pele + via. `pelevia.com.br`, `.com`, `.app`, `.ai` todos livres em 2026-08-20 |
| 9 | Camadas do motor | Piloto automático (previsível, invisível) + Radar (julgamento, ≤5 cartões/dia). Cartão que vira rotina desce para a automação. |
| 10 | Autopilot | Promoção por **tipo de mensagem**, nunca por confiança geral no usuário. Temas sensíveis (dinheiro, resultado clínico, reclamação) nunca ganham autonomia. |
| 11 | Chat / linguagem natural | Atalho secundário. Nunca o caminho principal de cadastro ou financeiro. |
| 12 | App | Do **profissional** (agenda no bolso, marcar atendimento como feito, foto antes/depois). Não é app do cliente final. |
| 13 | Plano de assinatura (membership) | **Peça central** do produto, com cobrança recorrente via **Asaas**. |
| 14 | Preço | Um número só. Sem módulo avulso. Sem multa de cancelamento. |
| 15 | Fora de escopo | Módulo avulso pago, multa de fidelidade, certificação SBIS no MVP, emissão fiscal própria (usar Focus NFe), marketplace, editor visual de campanha, multi-unidade. |

## Nome — verificação de domínio (2026-08-20)

Varredura de ~4.000 candidatos no registro.br, Verisign e nic.ai.

`pelevia` é um dos três únicos candidatos encontrados com **cobertura completa dos quatro TLDs**:

| TLD | Status |
|---|---|
| pelevia.com.br | livre |
| pelevia.com | livre |
| pelevia.app | livre |
| pelevia.ai | livre |

Outros com cobertura completa: `viceja`, `peleiq`.

---

## Terceira rodada — a base de IA passa a ser a tese (2026-08-21)

Pedido do fundador, em comentário ancorado na tela **Piloto automático** do mockup:

> Nessa seção devemos poder criar agentes. Eles herdam o principal: um local que
> possamos indexar links, documentos e todo um prompt para que cada agente possa
> usar de referência. E, em cada agente, possa ter seu prompt, documentos e links
> também. Com isso, construiremos agentes que interagem no sistema: seja pra
> automatizar tarefas ou automatizar atendimentos.

Seguido de: *"Temos que replanejar, pois a ideia central é o sistema com a base de
IA primeiro, com agentes atuando."*

Isto **não é um módulo novo**. É uma virada de tese, e foi tratada como tal.

### O que muda na tese

| | Antes | Agora |
|---|---|---|
| O que é o produto | Um motor fechado que lê o dado e empurra a próxima ação | Uma **base de IA** com acervo e agentes, onde o motor é o primeiro agente e o mais importante |
| Quem configura | Ninguém. O motor decide, a clínica aprova ou não | A clínica monta agentes em cima de um acervo, dentro de trilhos que ela não controla |
| Onde mora a inteligência | No código do motor | No código do motor **e** no acervo da clínica |

O que **não** muda: o Radar continua com teto de cinco, o guarda-corpo continua sem
bypass, a autonomia continua sendo por tipo de mensagem e o número em R$ continua
saindo de conta que dá para mostrar.

### Decisões travadas

| # | Decisão | Escolha | Nota |
|---|---|---|---|
| 16 | Quem cria os agentes | **Os dois.** Catálogo nosso, versionado e testado, mais agentes criados pela clínica em cima do mesmo acervo | O catálogo nosso é o piso de qualidade. O da clínica herda os trilhos, nunca os afrouxa |
| 17 | Detecção | **Híbrida.** O determinístico varre e pontua; um agente revisa a fila antes de virar cartão | Ver ressalva abaixo |
| 18 | Onde a base de IA entra | **Primeiro na arquitetura, não no cronograma.** Acervo, registro de agentes e runtime entram na Fase 1, junto com tenancy e auth. Agenda, atendimento e vendas continuam vindo antes das telas de agente | Sem dado de clínica o agente não tem sobre o que agir |
| 19 | Recuperação no acervo | Trecho + embedding em `pgvector`, no schema da clínica | A parte cara é a ingestão com classificação de privacidade, e ela é idêntica nos dois caminhos. Trocar busca textual por semântica depois exigiria reingerir tudo |
| 20 | O que o agente revisor pode fazer | **Só subtrair e reordenar.** Suprimir com motivo, fundir duplicata, reordenar, enriquecer a evidência | Não pode inventar oportunidade nem mexer no valor em R$. O número mostrado continua saindo da conta determinística |

### Ressalva registrada na decisão 17

O `scripts/risco_queda.py` encerra uma lição que custou caro: a régua de intervalo
mediano entre visitas não serve para cliente de pacote intensivo, porque quem faz
sessões em dias seguidos tem mediana de 1 a 2 dias e qualquer pausa normal vira
alarme falso. São duas réguas — ciclo clínico e comportamental.

Um agente barato erra isso. Um agente caro rodando por cliente, toda noite, custa
mais do que a mensalidade. Por isso a detecção continua determinística: é barata,
audível e já está certa. O agente entra depois, sobre uma fila pequena, onde
julgamento vale mais que aritmética.

`tmp/spreadsheets/` continua sendo o corpo de regressão, e a paridade com o Python
continua sendo pré-requisito de qualquer melhoria.

### Cinco trilhos novos, que valem inclusive para agente da clínica

1. **O filtro de privacidade roda na ingestão do acervo, não só antes de compor.**
   É o furo mais grave do pedido original: documento subido pela clínica entra no
   modelo por uma porta que o desenho atual não cobre. Classificação na entrada,
   antes de qualquer trecho ficar recuperável.
2. **Prompt não concede autonomia.** Autonomia continua por tipo de mensagem, por
   clínica, do lado da plataforma. Prompt de clínica mandando "envie sem perguntar"
   não faz nada.
3. **Toda chamada de ferramenta é permissionada e auditada.** O agente só aciona
   capacidade concedida explicitamente, e cada chamada vai para o log.
4. **Agente da clínica nunca recebe capacidade de dinheiro, resultado clínico ou
   reclamação.** É a mesma lista permanentemente manual da decisão 10.
5. **Agente da clínica divide o mesmo teto do Radar.** Cinco cartões por dia é do
   sistema inteiro, não por agente. Senão a disciplina que faz o Radar encolher morre
   na primeira clínica que criar três agentes.

### Risco comercial registrado

A decisão 14 é "um número só". Agente revisando fila toda noite, por clínica, é
**custo variável de modelo** contra preço fixo. Precisa de teto por clínica e de
medição desde o primeiro dia, senão a conta de LLM come a margem em silêncio.
Não bloqueia a construção; bloqueia a definição do número.

### Ainda em aberto

1. Prompt do agente conflitando com o prompt principal: sobrescreve ou soma?
   **Assumido enquanto não decidido:** soma, com o específico vencendo em conflito
   direto, e o trilho da plataforma vencendo os dois.
2. Agentes acionam uns aos outros, ou cada um roda isolado?
   **Assumido enquanto não decidido:** isolado. Encadeamento é superfície de risco
   grande demais para entrar sem decisão explícita.

---

## Fechada — fornecedor de embedding: OpenAI (levantada em 2026-08-22, decidida em 2026-08-23)

A decisão 19 escolheu `pgvector` no schema da clínica e fixou 1536 dimensões.
Ao implementar a Task 12f apareceu o furo: **a Anthropic não tem API de
embedding.** A decisão 19 escolheu onde guardar o vetor e nunca escolheu quem o
produz.

O que já está resolvido:

- A porta `Embedder` existe, é separada do `LlmProvider` e fixa a dimensão no
  tipo. Trocar de modelo é migração de schema mais reprocessamento do acervo
  inteiro, e o tipo diz isso na cara.
- A recuperação **funciona sem embedding**: `portaDeBusca` cai para busca
  textual do Postgres quando nenhum vetor é passado. O acervo é utilizável hoje,
  com qualidade pior.

O que falta decidir, e o que cada caminho custa:

| Caminho | Dimensão | Custo da escolha |
|---|---|---|
| Voyage AI (recomendado pela própria Anthropic) | `voyage-3` tem 1024 | Migração da coluna `vector(1536)` e reprocessamento |
| OpenAI `text-embedding-3-small` | 1536 | Encaixa sem migração, mas traz um segundo fornecedor de IA |
| Modelo local (`bge-m3`, `e5`) | varia | Sem custo por chamada e sem terceiro; precisa de GPU ou aceita latência |

**Nada disso bloqueia a Fase 1b.** Bloqueia a qualidade da recuperação, não a
existência dela. Fica aberta até haver acervo real de clínica para medir se a
busca textual já resolve — decidir antes disso é decidir sem dado.

**Atualização de 2026-08-24 — a decisão saiu do caminho crítico (Task 12f2).**
O adaptador foi escrito contra o formato `POST /embeddings` da OpenAI, que é o
mesmo que Voyage e os servidores locais (TEI, vLLM, llama.cpp, Ollama) falam.
Escolher o fornecedor passou a ser `baseUrl` + `model` + chave, não uma
reescrita. Três coisas ficaram resolvidas junto:

- A dimensão é conferida **antes** de o vetor chegar ao banco. Lá o erro seria
  `expected 1536 dimensions` sem dizer qual modelo nem qual trecho.
- `knowledge_chunks.embedding_model` guarda quem produziu cada vetor, e
  `trechosParaReprocessar` responde "o que ainda não está no modelo de hoje" —
  sem isso, trocar de modelo é reprocessar às cegas, e uma reindexação
  interrompida deixa metade do acervo comparando vetores de dois modelos. Isso
  não falha: devolve resultado ruim.
- Fornecedor fora **não** cancela a ingestão: o trecho entra sem vetor e
  continua recuperável por texto. Pior é melhor que ausente.

**Decisão de 2026-08-23 — OpenAI `text-embedding-3-small`.**

Preço conferido no dia, por milhão de tokens: OpenAI **$0,02** (metade em lote),
GLM `embedding-3` ¥0,50 ≈ **$0,07**, Kimi tem endpoint compatível mas **não
publica preço**, e a Anthropic não vende embedding — indica a Voyage.

**O preço não foi o que decidiu.** O acervo inteiro de uma clínica cabe em
poucos milhões de tokens, o que dá centavos; reprocessar tudo todo mês continua
dando centavos. Preço aqui é ruído.

O que decidiu foi a **dimensão**: `text-embedding-3-small` produz 1536 nativo,
que é exatamente o que o tipo e a coluna `vector(1536)` exigem. `voyage-3` tem
1024 e custaria migração de schema mais reprocessamento da frota inteira antes
de existir a primeira clínica. Escolher o que encaixa é escolher não pagar essa
conta.

Não esperamos acervo real, ao contrário do que esta seção previa, e a razão é
que a espera deixou de comprar informação: com o adaptador falando o formato
comum, trocar de fornecedor depois é `baseUrl` + `model` + chave. O que a espera
custava era o acervo continuar sem indexar.

**A ressalva que fica:** o texto sai do Brasil. O filtro de privacidade roda
antes da chamada e barra o que é sensível (regra 5, e regra 9 na porta do
acervo), mas o resto do documento atravessa para os EUA. Isso vira conversa com
a clínica-piloto e, depois, cláusula de contrato — não é problema técnico e não
se resolve escondendo. Modelo local (`bge-m3`) continua sendo a saída para quem
recusar, e o adaptador já fala com ele.

Configuração em `packages/adapters/src/embedder/padrao.ts`, por variável de
ambiente e **por plataforma, não por clínica**: o vetor de uma clínica nunca é
comparado com o de outra, mas trocar de modelo é reprocessar tudo, e isso é
decisão de quem opera a frota.

---

## Fechada — quem escolhe o motor de chat: a plataforma, por clínica (2026-08-23)

O motor de chat ganhou catálogo — `llm_engines` no banco de controle, com
`tenants.llm_engine_id` apontando para uma linha, nulo querendo dizer "o padrão
da plataforma". Mesma forma de `datasources`, pelo mesmo motivo: trocar o motor
de uma clínica vira um `update` de uma linha, e a credencial continua fora do
Postgres, atrás de `secret_ref`.

**A clínica não escolhe, e não existe tela para isso.** É a decisão 14 levada a
sério: preço único significa que botão que gasta dinheiro da plataforma não fica
na mão de quem não paga a conta. A alternativa considerada — a clínica traz a
própria chave (BYOK) — resolveria a margem por outro caminho e continua
disponível se um dia a venda pedir, mas custa tela, guarda de credencial e uma
história de erro para quando a chave dela falhar às três da manhã.

O catálogo nasce aceitando **só `kind = 'anthropic'`**, porque é o único
adaptador de chat que existe. Um adaptador OpenAI-compatível (GLM, Kimi, OpenAI)
seria mais uma peça construída e não chamada — o chat inteiro ainda não é
chamado por ninguém. Abrir é um `check` de uma linha mais o adaptador, no dia em
que a varredura noturna passar a chamar de verdade.

Preço fica no banco, quatro colunas em dólares por milhão, pelo motivo que o
próprio adaptador registra: preço muda, e tabela desatualizada em código não
quebra nada — só faz o relatório de custo mentir, que é pior que não ter
relatório.

---

## Fechada — o worker do acervo, e o que ele expôs (2026-08-23)

A ingestão existia inteira e **não era chamada por ninguém**. `portasDeIngestao`,
`portaDeBusca` e `trechosParaReprocessar` tinham zero chamadas fora de teste; a
Base de IA sabia listar e marcar "ler de novo"; nada nunca lia. `tools/acervo`
é o consumidor que faltava: pega o que está `pending`, chama `ingerir`, e é
processo separado porque ingerir é lento e não pode morar num ciclo de request.

Ligar a fila expôs três bugs que só apareceriam com a primeira clínica de
verdade, e os três são a **mesma** falha de raciocínio:

1. `EstadoDaFonte` na tela era `"pending" | "indexing" | "ready" | ...`.
   Nenhum desses dois últimos existe no enum `ingest_state`.
2. `ClasseDePrivacidade` tinha `"internal"`, que também nunca existiu.
3. `marcarParaReindexar` comparava `state <> 'indexing'`. Postgres responde
   `invalid input value for enum` — o botão "Ler de novo" dava 500 desde o dia
   em que foi escrito.

A lição, e ela vale para o resto do código: **`Record<Uniao, T>` só protege
quando a união é verdadeira.** Sobre uma união errada ele é exaustivo do mesmo
jeito, compila, e devolve `undefined` em silêncio. Nada disso apareceu em teste
porque nenhum teste tirava uma fonte de `pending` — os que existiam escreviam
SQL cru, com os nomes certos, sem passar pelas funções.

A trava agora é estrutural: a lista mora em `ESTADOS_DE_INGESTAO` no core, e
`corpus.integration.test.ts` compara com `pg_enum`. Divergir fica vermelho.

**Sobre o buscador de link (SSRF).** O endereço é digitado por uma recepcionista
e o pedido sai de dentro da nossa rede. `buscadorWeb` recusa esquema fora de
http/https, resolve o DNS **e confere todos os IPs** antes de conectar, segue
redirecionamento à mão conferindo cada salto, e tem teto de bytes e de tempo.
Conferir só o nome não bastaria: um domínio público apontando para `127.0.0.1`
é exatamente como o ataque é escrito. Escrever o teste do IPv4 embutido em IPv6
encontrou um furo real — `new URL()` normaliza `::ffff:127.0.0.1` para
`::ffff:7f00:1`, e a primeira versão só casava a forma decimal.

**O que ainda não existe: subir arquivo.** `document` só é lido por
`buscar(locator)`, ou seja, do object storage — e não há tela de upload nem
extração de texto de PDF. Link e prompt-mestre funcionam de ponta a ponta;
documento espera o adaptador de armazenamento do deploy mais um extrator.

---

## Revista — Schedule-X adiado, não descartado (2026-08-22)

O stack escolheu **Schedule-X** para a agenda, com bom motivo: MIT, feito para
ser reestilizado, contra FullCalendar Premium (US$480/dev/ano) e DayPilot
(US$649+). A decisão de custo continua certa. A de *quando adotar* mudou ao
implementar as Tasks 14 e 14b.

O aviso estava no próprio critério de aceite: **"totalmente reestilizado —
nenhum padrão da biblioteca sobrevive"**. Se nada do padrão sobrevive, o que
resta é:

1. **Posicionamento** — que em CSS grid é `grid-row: N / span M`, umas quinze
   linhas de cálculo já testadas em `agenda/visoes.ts`.
2. **Arrastar e soltar para remarcar** — que **não está em nenhum critério** da
   14 nem da 14b.

E as três telas não são o que a biblioteca desenha:

| Tela | O que é | O que Schedule-X desenha |
|---|---|---|
| Dia | Tabela agrupada em Manhã/Tarde/Noite | Grade de horas |
| Semana | Grade de horas | Grade de horas ✓ |
| Mês | **Mapa de calor de ocupação** | Evento dentro da célula |

Duas das três brigariam com a biblioteca em vez de aproveitá-la.

**A decisão é adiar.** Quando remarcar-arrastando entrar num critério — e vai
entrar, é o gesto esperado numa agenda de clínica — a biblioteca passa a se
pagar, e reconstruir arrastar-e-soltar à mão seria pior do que adotá-la. O
cálculo em `agenda/visoes.ts` é puro e testado; trocar quem desenha não mexe
nele.

**O que se perde enquanto isso:** arrastar para remarcar, redimensionar para
mudar duração, e recorrência. Nada disso está pedido ainda.
