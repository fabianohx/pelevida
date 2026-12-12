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

---

## Fechada — campos personalizados da cliente (2026-08-23)

O cadastro nasceu com sete colunas fixas: nome, telefone, CPF, nascimento,
consentimento, saída e data. Sete colunas não descrevem uma clínica. Tipo de
pele, alergia, como conheceu, quem indicou — cada clínica quer as suas.

Duas opções estavam na mesa, etiquetas ou campos com tipo, e fechou em **campos
com tipo**: etiqueta responde uma pergunta binária, e "qual o fototipo dela" não
é binário, são seis.

A primeira implementação errou três decisões, todas corrigidas no mesmo dia.
Vale registrar as três porque o erro em cada uma tem a mesma forma: escolher a
opção que **parecia** mais segura e que na verdade só era mais fácil.

### 1. O campo vai para o modelo. A trava é por campo, não geral

A primeira versão deixava campo personalizado fora do prompt inteiro, e
justificava com a lista branca `FATOS_PERMITIDOS`. Estava errado: "quem indicou"
e "como conheceu" são exatamente o que falta ao agente para decidir o que dizer.
Ter o dado estruturado e não usá-lo é o arquivo que este produto existe para não
ser.

A trava certa é `agent_visible`, **por campo, padrão falso**. Lista branca
decidida pela clínica em vez de por mim. E `clientFields` chega ao modelo
separado de `facts` — `facts` são números que o motor calculou, com a lista
branca por espécie protegendo; `clientFields` é texto que uma pessoa digitou,
com um filtro próprio.

O filtro tem quatro peneiras, em `engine/campos-no-prompt.ts`: liberação por
campo, nunca clínico, o **valor** passando pela lista de termos sensíveis, e
limpeza de injeção no rótulo e no valor. A terceira é a que não é óbvia: a
clínica libera "Como conheceu" achando que é inofensivo, e alguém escreve "grupo
de emagrecimento". A quarta cobre o rótulo também — um campo chamado "Protocolo
de gordura localizada" com valor "sim" passaria se só o valor fosse conferido.

`clinical` e `agent_visible` são mutuamente exclusivos, e o par é proibido por
`check` no banco.

### 2. Duas tabelas, não um `jsonb` na cliente

`client_field_values(client_id, field_id, ...)` com três colunas de valor —
texto, número, data — e exatamente uma preenchida. O `jsonb` funcionava e era
pior por três motivos que só aparecem depois:

- **A chave virava o identificador de armazenamento.** Renomear órfãva todo
  valor, então renomear tinha que ser proibido — restrição que existia por causa
  do formato, não do domínio.
- **Número em `jsonb` não tem tipo do banco.** "10" ordena antes de "9", e
  `> 3` não existe.
- **Não havia integridade.** Chave escrita errado ficava lá para sempre.

O `check` garante que só uma coluna está preenchida; ele não pode garantir
**qual**, porque o tipo mora na outra tabela. Um gatilho fecha isso. As duas
travas se sobrepõem e o gatilho dispara primeiro — o teste do `check` desliga o
gatilho de propósito, senão apagá-lo não deixaria nada vermelho.

Com a tabela, `key` deixou de ter função e saiu. O nome é único só entre os
**ativos**, e reaproveitar o nome de um arquivado passou a ser legítimo: os
valores antigos ficam presos ao campo antigo pelo `id`.

### 3. Trocar o tipo é migração, não proibição

A primeira versão proibia, com gatilho. Honesto e inútil: a clínica cadastra
"Sessões" como texto no primeiro dia e descobre no segundo que queria número.

O caminho é simular, mostrar o estrago, e só então gravar. A tela lista **de
quem** é a ficha que perde valor e **o que** está escrito nela, porque
frequentemente a decisão certa é corrigir três fichas à mão antes de trocar. Sem
perda, troca direto — diálogo que sempre aparece é diálogo que ninguém lê.

A gravação apaga tudo, troca o tipo, e reinsere o que converteu. Parece violento
e é o único jeito correto: o gatilho confere cada linha contra o tipo **atual**,
então uma linha antiga que sobrevivesse ficaria inconsistente sem nada acusar.

**O teste dessa limpeza estava furado e o furo foi achado por mutação.** Ele
usava só valores que convertem, e nesse caso o `upsert` zera a coluna velha
sozinho — remover a limpeza não quebrava nada. Com um valor que **perde**, a
linha antiga sobrevive no banco e a leitura a descarta em silêncio, que é o pior
formato de defeito: consulta certa, banco errado.

### O que continua valendo da primeira versão

- **`clinical` é filtro de consulta, não de tela.** O valor não sai do Postgres
  para quem não tem `clinical.read`. Esconder na tela deixaria "dipirona" no HTML
  da grade.
- **Arquivar, nunca apagar.** E `gravarValores` pula arquivados: eles não estão
  no formulário, chegariam sempre ausentes, e ausente significa apagado.
- **A leitura é mais tolerante que a escrita.** A escrita recusa escolha fora da
  lista; a leitura não, senão remover uma opção apagaria da tela o valor de quem
  respondeu aquilo.
- **A coluna da grade é prefixada com `campo:`** — e o que vem depois é o `id`,
  não o nome, para renomear não derrubar a preferência de quem já mexeu na grade.

Nove mutações verificadas em vermelho: lista branca por campo removida, filtro
de termos sensíveis removido, rótulo deixando de ser conferido, limpeza de
injeção removida, `clinico + visivelParaAgente` permitido, gatilho de coerência
de tipo removido, limpeza antes da troca removida, gravação tocando arquivados,
e `numeric` deixando de ser convertido de string.

### O que não foi feito

O motor ainda não **pontua** com campo personalizado — ele só é citado na
mensagem. "Quem veio por indicação volta mais" é uma régua boa e seria inventada
sobre dado que nenhuma clínica preencheu ainda.

---

## Fechada — trazer o Belle mais de uma vez (2026-08-24)

O importador existia e entrava **uma vez só**: numa transação, e **recusando**
rodar numa clínica que já tivesse gente. A recusa é a proteção certa para o dia
da migração — a primeira carga tem que cair num schema limpo — e não serve para
mais nada. A clínica continua operando no Belle enquanto experimenta o Pelevia,
e o que ela precisa é trazer de novo na semana seguinte sem virar duas clínicas.

### O que não dá para fazer, e por quê

**O Belle não tem API de leitura.** Reconferido hoje na central de ajuda deles:
as integrações são Markkit, Pluga/Facebook Leads Ads, Pluga/RD Station,
WooCommerce e Solutto — todas de **entrada**, para receber lead. Nenhuma devolve
cliente, agenda ou venda. A `BELLE_API_KEY` que existe na conta não abre
endpoint de consulta.

Então a tela não pede chave, e **diz na própria tela por que não pede** — a
pergunta ia chegar ao suporte de qualquer jeito. O que sai do Belle é Excel, e é
Excel que entra. O resto do desenho é o que foi pedido e é o que importa:
escolher o que trazer, dar play, ver o que foi criado e o que foi atualizado.

**Reconferido em 2026-12-12**, e a resposta é a mesma, com um detalhe a mais.
A central de ajuda segue sem API pública. Existe uma API **interna** — a que a
própria tela do Belle chama, em `app.bellesoftware.com.br/api/release/controller/`
— e há quem a tenha mapeado de fora. Ela autentica pelo token de sessão do
login, não pela `BELLE_API_KEY`: a chave volta `401 Token inválido ou
bloqueado!` em endpoint de leitura. Ler por ali seria login automatizado contra
contrato não documentado, que muda sem aviso — o mesmo risco do Baileys, sem a
desculpa de não haver alternativa. Continua sendo Excel.

No dia em que houver API, o que muda é a função que lê. Escopo, reconciliação e
placar continuam iguais.

### A chave é o número que o Belle usa

`source` + `external_id` em `clients`, `professionals`, `services`,
`attendances` e `sales`, com índice único parcial. O Belle já mandava o número:
o nome vem `14648261-JAKELINE ...`, e as planilhas têm `ID` e `ID Venda` — o
leitor simplesmente não olhava para essas colunas.

Índice **parcial** (`where external_id is not null`) para a linha cadastrada à
mão não brigar por ele. E um `check` de que `source` e `external_id` andam
juntos: um número sem sistema de origem é o que faz a rodada seguinte casar a
linha errada.

Detalhe que custou uma hora: `on conflict` sobre índice parcial exige repetir a
condição na cláusula. Sem isso o Postgres responde "no unique or exclusion
constraint matching", que não menciona índice parcial.

### Quatro problemas que só apareceram com dado real

O corpo de regressão passou verde e a planilha de verdade — 8.115 atendimentos,
897 vendas — achou quatro coisas:

1. **Teto de 1 MB do Server Action.** O export de atendimentos de dois anos tem
   936 KB. O sintoma é 500 no log e nada de útil na tela. Teto subiu para 32 MB,
   não para ilimitado: o corpo fica em memória antes de a ação começar.
2. **Uma pessoa virava duas** quando um relatório trazia o código e o outro não.
   `indiceDeCodigos` empresta o código de onde ele existe para onde não existe.
3. **CPF envelhecia junto com o nome.** O nome mais recente é o certo — o Belle
   guarda a grafia do dia do cadastro. O CPF não: uma linha nova sem CPF não
   sabe mais que uma linha velha com CPF, ela só não traz a coluna. Tratados
   pela mesma régua, o CPF de junho sumia por causa de um atendimento de julho —
   e sem CPF a adoção nunca acontecia.
4. **`clients.cpf` é único e o Belle tem cadastro duplicado.** Sete casos na
   clínica de teste. As duas fichas entram, porque cada uma carrega parte do
   histórico; só a primeira leva o documento, e o resto é contado numa coluna
   própria do placar. É problema de dado da clínica, e ela só resolve se souber.

### Adoção: por CPF, nunca por nome

Uma ficha cadastrada aqui à mão pode ser a mesma pessoa que vem do Belle.
Adotá-la — apontar o `external_id` para ela — evita a duplicata. Por CPF, que é
único e não erra. **Por nome não**: duas Marias Silva numa clínica de cinco mil
pessoas é o caso comum, e um casamento errado funde duas fichas, prontuário
incluído, sem jeito bom de desfazer.

Adoção é contada em separado no placar porque é o único momento da importação em
que encostamos numa linha que não fomos nós que criamos. A clínica precisa poder
olhar aquele número e achar grande demais.

### A ordem entre desduplicar CPF e adotar

As duas regras estão certas e a ordem entre elas decide. A desduplicação
perguntava "quem já é dono deste CPF" sem filtrar por origem, e a ficha
cadastrada à mão respondia que sim — então o CPF era removido **antes** de a
adoção acontecer, a ficha da clínica ficava órfã e uma nova nascia ao lado.

Só conta como dono quem já veio do Belle. O teste que trava isso existe porque
foi assim que quebrou, e um comentário não teria segurado.

### Verificado com a clínica de verdade

Duas rodadas seguidas sobre os mesmos exports:

| | 1ª rodada | 2ª rodada |
|---|---|---|
| Clientes | 1.365 novas | 0 novas, 1.365 atualizadas |
| Profissionais | 17 | 0 novas, 17 atualizadas |
| Serviços | 423 | 0 novos, 448 atualizados |
| Atendimentos | 8.115 | 0 novos, 8.115 atualizados |
| Vendas | 897 | 0 novas, 897 atualizadas |

Sete mutações verificadas em vermelho: índice único de origem removido, fecho de
escopo sem dependências, índice de códigos removido, CPF voltando a envelhecer,
adoção por nome, linha sem identificador voltando a entrar, e a desduplicação
roubando a linha da adoção.

### Passe de simplificação (2026-08-24, depois)

Quatro revisões independentes sobre o diff — reuso, simplificação, eficiência e
altitude. O que valeu:

- **A limpeza de prompt era o mesmo pipeline de regex escrito duas vezes.**
  `limparVozDaClinica` e `limparParaPrompt` viraram uma função só em
  `packages/core/src/privacy/prompt.ts`. É guardiã da regra 5; morar em dois
  lugares significava a lista de padrões crescer num e não no outro.
- **`adotados` e `cpfRepetido` estavam no tipo genérico** e só valiam para
  cliente — duas colunas de travessão nas outras quatro linhas da tela. Viraram
  `ContagemDeClientes`, e a tela mostra os dois em prosa, só quando aconteceram.
- **`EscopoDoRepo` era cópia à mão de `EscopoDaImportacao`.** Objeto novo em
  `OBJETOS_IMPORTAVEIS` chegava ao núcleo e o repositório ignorava em silêncio.
- **`trocarTipo` refazia a conta de `simularTroca`** — a duplicação que o próprio
  comentário do arquivo dizia ser perigosa. Passou a chamar a prévia.
- **Estado morto:** `resumo` e `arrastados` eram preenchidos pela ação e nunca
  lidos. Removidos, e `resumoEmTexto` foi junto por ficar sem chamador.

### O upsert em lote, e o que ele custou para achar

O achado de eficiência era o mais caro e o mais claro: um `insert` por linha
dentro de `for` dá **~12 mil idas sequenciais** numa clínica de verdade. O custo
não é só tempo — a transação de escrita fica aberta os 32 segundos inteiros, e
sob PgBouncer em modo transação isso segura uma conexão do pool. Duas clínicas
importando ao mesmo tempo já arrisca a frota.

`unnest` e não `values (...), (...)`: `values` gera um placeholder por célula e
o Postgres para em 65.535 parâmetros; com `unnest` é um array por coluna, e o
tamanho do lote deixa de ser conta de risco.

Medido, mesma clínica, mesmos arquivos:

| | antes | depois |
|---|---|---|
| 1ª rodada | 16 s | **1,5 s** |
| 2ª rodada | 32 s | **1,2 s** |

Números idênticos nas duas versões — 1.365 clientes, 17 profissionais, 423
serviços, 8.115 atendimentos, 897 vendas, 7 CPF repetidos, 21 fora.

**Dois defeitos que só o dado real achou, de novo:**

1. `source` e `external_id` trocados na ordem das colunas do `insert ... select
   *, origem from unnest(...)`. O `unnest` devolve as colunas de dado e depois a
   chave; a constante tem que vir por último no `select` **e** por último na
   lista de colunas.
2. **`ON CONFLICT DO UPDATE command cannot affect row a second time.`** O Belle
   lista a mesma venda uma vez por item, então dois `ID Venda` iguais chegam na
   mesma rodada. A versão linha-a-linha tolerava sem avisar — cada `insert` era
   um statement, e o último sobrescrevia. Em lote o Postgres recusa o statement
   **inteiro**. A regra agora está escrita (`o último ganha`) em vez de ser um
   efeito da ordem de execução, e tem teste.

### Dois achados pulados, com motivo

- **`validarValores` é parecido com o `validarCorpo` do prontuário.** Não existe
  helper pronto; seria criar uma base compartilhada entre dois domínios que
  diferem de propósito — prontuário tem hash e imutabilidade, campo de cliente
  não. Fora do escopo deste diff.
- **`const CAMPO` copiado em 8 telas.** Real, mas 5 cópias são anteriores. A
  correção certa é um componente de input em `packages/ui` e migrar as 8 —
  mexer em arquivos que não são deste trabalho. Fica registrado.


## A noite ligada (2026-08-24)

O motor existia inteiro e nunca tinha rodado. `rodarVarredura` era função pura,
testada, sem chamador; `varrerAClinica` em `tools/noite` era um `console.log`.
Faltava a peça entre o Postgres e ele.

### Motor de chat: OpenAI, com o adaptador do formato

A decisão de 2026-08-23 abriu o catálogo `llm_engines` aceitando só `anthropic`,
porque era o único adaptador de chat que existia, e registrou que abrir seria
"esta linha mais o adaptador". O adaptador entrou:
`packages/adapters/src/openai/llm.ts`, contra `POST /chat/completions` — que é o
formato da OpenAI, do GLM, do Kimi e de um servidor local. `openai` no `kind` é
o nome do **formato**, não do fornecedor; o que troca de vendor é `base_url`.

Padrão da frota: `gpt-5.4-mini`, $0,75 entrada / $0,075 cache / $4,50 saída por
milhão. Uma mensagem composta custa 0,029 centavo de dólar.

Três coisas que o formato faz diferente da Anthropic e que passariam batido:

1. **`prompt_tokens` inclui os tokens cacheados.** Na Anthropic, `input_tokens`
   exclui. Somar sem subtrair cobra o token de cache duas vezes, e o erro cresce
   justamente quando o cache está funcionando.
2. **Ponto não é aceito em nome de função** (`^[a-zA-Z0-9_-]+$`). As capacidades
   se chamam `agenda.read`; a chamada volta 400. Tradução para `agenda__read` na
   ida e de volta na chegada.
3. **`max_tokens` é recusado pelos modelos de raciocínio.** É
   `max_completion_tokens`, e a recusa seria 400 na primeira noite.

O prompt de composição saiu dos dois adaptadores para
`packages/adapters/src/composicao.ts`. Duas cópias divergem, e o sintoma seria a
clínica no motor A recebendo texto melhor que a do motor B sem nada no código
dizendo por quê.

### O gestor

O agente embutido que lê a noite antes de a clínica acordar. Entra depois da
pontuação, sobre a fila, e faz duas coisas: revisa (suprime, funde, reordena,
anota) e escreve o relatório do dia.

**A regra 12 virou uma função, não um parágrafo.** `lerVeredicto` monta o
`ReviewVerdict` campo a campo em vez de espalhar o JSON. Um modelo que responda
`{"add": [...], "valorCents": 90000}` não é recusado — ele escreve num lugar que
não existe. O que sobrou fica registrado em `ignorado`.

A fila vai por **id**, nunca por nome. Não é economia de token: o nome não ajuda
a julgar, e o que não é mandado ao modelo não vaza dele.

### Três defeitos que só rodar achou

A primeira noite de verdade, contra a base importada do Belle: **324
oportunidades, 324 mensagens escritas, 324 bloqueadas, 5 minutos e 22
segundos.** O gestor estourou o teto de token e a noite ficou sem revisão.

1. **Composição antes do guarda-corpo.** Cinco das doze regras julgam sem ver o
   texto — opt-out, consentimento, horário, frequência. Numa base recém-importada
   isso é quase toda a fila: 1.365 dos 1.378 clientes vieram do Belle sem
   consentimento registrado, e o Belle não exporta essa coluna.
   `avaliarAntesDeCompor` roda o subconjunto **antes** do revisor e da
   composição. Não é bypass e a regra 4 continua inteira: o pré-filtro só sabe
   dizer "não", e quem passa enfrenta as doze depois de composto. O veredicto
   lista só as regras que rodaram — alegar que as outras sete passaram seria uma
   auditoria mentindo sobre si mesma.

   **322 s → 3,2 s**, e zero chamada de modelo desperdiçada.

2. **A fila inteira no prompt do gestor.** 324 linhas viraram 36 mil tokens de
   entrada e uma resposta cortada em 4.096 — `budget_exceeded`, noite sem
   revisão. `MAX_FILA_DO_GESTOR = 40`: o Radar mostra cinco cards, e pedir
   julgamento sobre a linha 200 é pagar token para reordenar o que ninguém vai
   ver. O pedido diz quantas ficaram de fora.

3. **`Promise.all` dentro de `withTenant`.** Uma transação é uma conexão; o
   driver serializa e emite um aviso de depreciação. O comentário que eu tinha
   escrito — "as seis consultas correm juntas" — era falso.

### Migração não semeia dado

Duas vezes no mesmo dia: `engine_settings` e a linha do agente gestor. Nos dois
casos typecheck e teste unitário passaram, e quem reclamou foi
`export.integration.test.ts`.

O motivo é que **schema provisionado tem que nascer vazio**. Restaurar um export
dentro de um schema com linha semeada bate no `unique` dela, e a saída óbvia —
apagar as tabelas antes de restaurar — esbarra em metade delas ser append-only
por gatilho, por desenho.

A primeira linha nasce no primeiro uso (`garantirAgenteEmbutido`, com `on
conflict do nothing`) ou no caminho de escrita da tela. `pnpm lint:migracao`
recusa `insert into` em migração.

### O selo do trilho contava outra coisa

O menu dizia 325 e a tela mostrava 9. `contadoresDaShell` contava
`opportunities where status = 'open'`, de **toda** rota; o Radar mostra
`route = 'radar'`. Era invisível enquanto nada persistia bloqueio em volume — e
a varredura persiste, de propósito, porque a ausência de um card é
indistinguível de o motor não ter rodado. O comentário logo acima da consulta
já avisava do risco de "o menu dizendo 9 e o título dizendo 8"; o número só
ficou grande o bastante para ninguém achar que era arredondamento.

### Documento no acervo

`document` era a terceira espécie do enum e não tinha caminho: a tela não subia
arquivo e o worker só sabia baixar HTTP. Agora sobe PDF, `.docx`, texto e
markdown até 20 MB, e o `buscar` do worker separa rede de armazenamento pela
**forma do endereço** — `https://` é rede, o resto é chave.

- **PDF por `unpdf`, `.docx` por `fflate` mais regex.** Um `.docx` é um zip com
  o texto em `word/document.xml`; extrair é descompactar e tirar o que está
  entre as etiquetas. A biblioteca grande faria isso por baixo, e a diferença
  dela é fidelidade de formatação — que é justamente o que se joga fora.
- **O leitor de PDF desanexa o buffer.** Depois de `extrairTexto`, `byteLength`
  é zero. O sintoma seria toda fonte de documento gravada com zero bytes, que é
  o número que a Base mostra para dizer se o arquivo foi lido.
- **A chave do objeto não carrega o nome do arquivo.** Chave vaza — log, URL,
  mensagem de erro — e `anamnese-maria-silva.pdf` é o nome de uma pessoa num
  lugar sem isolamento de clínica.
- O `.doc` antigo é recusado na porta, com o recado que resolve: salve como
  `.docx`.

Conferido de ponta a ponta: PDF de 3,3 MB subido pela tela, lido pelo worker,
classificado como `sensitive`, cortado em 6 trechos, todos com vetor de
`text-embedding-3-small`.

### `"use server"` só exporta função async

Um `export const MAX_BYTES` na ação do acervo. Compila, passa no `tsc`, passa no
Biome, e derruba a página em tempo de execução — não é regra do TypeScript, é do
Next, e nenhuma das duas ferramentas a conhece. `pnpm lint:use-server` agora
recusa.

## Consentimento de contato por link (2026-08-24)

A noite ligada expôs o que faltava: `clients.consent_contact` era lido em cinco
lugares e **escrito em nenhum**, fora a anonimização, que só o apaga. Numa base
importada do Belle — que não exporta essa coluna — o motor detectava 324
oportunidades e bloqueava as 324.

Duas formas de resolver estavam na mesa. **A**: um botão na ficha da cliente,
meio dia de trabalho, resolve o caso do balcão. **B**: um link que a própria
pessoa abre e decide. O Fabiano escolheu B, e é a que dá prova de verdade — o
art. 8º §1º da LGPD pede demonstrar o consentimento, não afirmar que ele existe.

### O desenho

`/c/<tenantId>/<token>`, público, fora de `(app)`. A clínica vai na **URL**
porque a página não tem sessão para dizer de quem é o token; a alternativa era
uma tabela de roteamento no banco de controle, com o mesmo token repetido em
dois lugares e duas chances de divergirem.

O token é 32 bytes aleatórios e **o banco guarda o resumo**, como senha. Link
aparece em log de servidor, em histórico de navegador e na prévia do WhatsApp.
Ele sai para a planilha uma vez e morre com o request — por isso gerar e
exportar são o mesmo `POST`, e não dois botões.

### Quatro decisões que parecem detalhe

- **A página não mostra nada da pessoa, nem o primeiro nome.** Link é
  encaminhado: vai para o grupo da família, para o print no trabalho, para o
  telefone que trocou de dono. Um "Olá, Ana" conta a quem abriu que a Ana é
  cliente daquela clínica, e clínica de estética é onde isso não é trivial.
- **Token expirado e token inexistente dizem a mesma frase.** Distinguir conta a
  quem enumera endereços que aquele já foi válido, e não ajuda quem chegou pelo
  link certo — para essa pessoa o caminho é o mesmo.
- **Os dois botões têm o mesmo peso.** Uma página onde o "não" é um link cinza
  no rodapé colhe o número em vez da resposta, e a LGPD chama isso de
  consentimento viciado.
- **Recusa vira opt-out**, não ausência de consentimento. Sem consentimento é
  "ainda não perguntamos" e permite perguntar de novo; opt-out é "ela disse
  não". Tratar as duas igual manda um segundo link para quem acabou de recusar.

### O que o banco já sabia e eu não

`registrarDecisao` escrevia `opted_out_at = null` no caminho do "sim" — uma
gentileza para quem mudasse de ideia. Um gatilho de `0018_channels` recusa:
*"opted_out_at não volta a ser nulo: quem pediu para sair, saiu."*

A regra do banco está certa e é mais forte que a minha linha. O "sim" de um link
antigo agora é **registrado** — a resposta aconteceu — e **não** desfaz um
opt-out posterior. `acharLink` devolve `saiu` junto para a página confirmar o que
de fato vale, e não o que o botão dizia. É o único ponto do produto onde a
decisão registrada e o efeito dela divergem, e ele tem teste.

### `comConvite`: o portão de quem não tem sessão

A guarda `check-tenant-guard.sh` recusou a ação pública — "server action sem
portão" — e estava certa em perguntar. A resposta não foi abrir exceção para o
arquivo, e sim dar nome à categoria.

`comConvite(tenantId, fn)` em `@pelevia/app-kit` é o terceiro portão, ao lado
de `comClinica` e `comoProfissional`. Ele não exige login porque não há; o que
o faz um portão é recusar id malformado e clínica inativa **antes** de abrir a
transação, e devolver `null` igual nos três casos de falha. A guarda o aceita e
confere que ele próprio chama `nomeDaClinicaAtiva` — mesmo padrão com que ela já
conferia que `comoProfissional` passa por `exigirClinica`.

Sem isso, a página chamaria `withTenant` com uma string vinda da URL, e a única
coisa entre um id chutado e uma transação aberta seria o cuidado de quem
escreveu a página.

### Guarda nova: rota pública é decisão

Não existe middleware neste projeto. A autenticação do `apps/web` mora no layout
de `app/(app)/`, e criar um diretório fora dele publica a tela na internet — o
sintoma é silêncio, porque a página funciona.

`pnpm lint:rota-publica` tem a lista fixa, com o motivo de cada entrada.
Escrevendo-a, apareceram duas rotas do `apps/pro` que eu não conhecia: `(pro)`,
que não tem layout de grupo e depende de cada arquivo chamar `comoProfissional`,
e `arquivo/`, que serve foto clínica e confere a clínica da sessão contra o
prefixo da chave. As duas estão protegidas — mas pela forma frágil, a que depende
de alguém lembrar, e agora isso está escrito.

### E um erro meu

Escrevi o módulo novo por cima de `privacy/consentimento.ts`, que já existia e
já continha a regra lida por quatro lugares. Recuperado do git; o módulo novo
virou `link-de-consentimento.ts`. O nome genérico foi o convite — "consentimento"
descreve tanto a regra quanto o mecanismo.

## O card do Radar, mais visual (2026-08-24)

"A tela está com texto demais." Metade era defeito que entrou junto com a
varredura noturna, não escolha de desenho — e o conserto sozinho corta metade
do texto. Mockup em `claude.ai/code/artifact/9d189730`, feito com os tokens do
próprio produto e a Inter de `assets/fonts/`, para a comparação ser fiel.

### Os três defeitos

1. **A evidência virou parágrafo.** O card sempre renderizou pares — é o par
   `última visita: há 146 dias` que deixa a dona conferir a conta em vez de
   confiar nela. A varredura gravava tudo numa chave só, e a tela mostrava
   fielmente: um par, com um parágrafo dentro.
2. **A nota do revisor era colada na explicação.** Quando ele parafraseava a
   régua — e parafraseava —, o card dizia a mesma coisa duas vezes com
   maiúsculas diferentes. Agora é campo próprio, e a redundância ficou
   **visível**: foi preciso apertar o prompt para `enrich` só aceitar o que a
   fila não diz. Depois disso o gestor passou a devolver lista vazia, que é a
   resposta certa quando não há o que acrescentar.
3. **`Ficou no Radar: Aguardando aprovação`** em todos os cards, sempre igual.
   A tarja continua para o motivo que difere — o guarda-corpo mandando dinheiro
   para uma pessoa decidir — e some quando não diz nada.

### O que entrou

Barra de chance (comparar 12% e 41% sem ler), rótulo da espécie, e o histórico
de doze meses.

O gráfico é lido **na hora de mostrar**, não gravado com a oportunidade: o card
fica aberto o dia inteiro, e uma cliente que apareceu de manhã tem que aparecer
no gráfico à tarde. Uma consulta para os cinco cards, com a grade de meses
gerada no banco para que mês sem visita seja zero em vez de sumir — um gráfico
que pula os meses vazios esconde exatamente o que se quer ver.

A escala é **a própria cliente**. Uma escala comum faria a de uma visita por mês
virar um traço plano ao lado da de pacote intensivo, que é onde o sinal está.

O gasto do ano voltou ao card e **não** aos fatos do modelo. `FATOS_PROIBIDOS`
vale para o que sai da clínica; a dona vê o gasto da própria cliente, e é o
número que separa "manda hoje" de "manda quando sobrar tempo".

### O que a revisão achou além disso

- **A espécie chegava ao componente e não era desenhada.** Consertado: uma linha.
- Não dá para abrir a ficha da cliente pelo card — o `clientId` nem é passado.
- Não existe desfazer para o "Enviar", que é irreversível.
- Com cards na tela, as retidas pelo teto ficam invisíveis; só o estado vazio as
  conta.
- O R$ do cabeçalho é soma de estimativas e é o único número da tela sem conta
  à mostra.
- Nada diz **quando** a mensagem sai — o guarda-corpo pode adiar por horário de
  silêncio, e a confirmação diz só "Enviando".

Os cinco últimos ficam registrados, não feitos.

### Três armadilhas do dia

- **`rounded-t-[1px]`** passou no typecheck e sumiu na tela: `theme.css` apaga a
  escala do Tailwind, então classe fora do vocabulário não falha. `lint:tokens`
  pegou.
- **Crase dentro de template literal**, pela terceira vez num dia — agora num
  prompt de agente.
- **`delete ... where detected_on = current_date`** apagou o dia errado: já era
  02h UTC, então `current_date` no banco era o dia seguinte ao que eu queria. As
  linhas velhas sobreviveram, o `on conflict do nothing` não reescreveu, e eu
  passei vinte minutos procurando um bug no código que estava certo.

## As cinco da revisão do Radar (2026-08-25)

### Desfazer, e o buraco que ele revelou

"Enviar" é irreversível — a mensagem chega no WhatsApp de uma pessoa. A janela
de arrependimento não é um estado de tela: é `messages.send_after`, que o
remetente obedece. Trinta segundos no caso normal; até a manhã seguinte quando
a mensagem foi adiada.

Fazendo isso apareceu um furo real: **o guarda-corpo julga o horário na
varredura, às três da manhã, e o envio acontece na aprovação**. Aprovar às 23h
enfileirava uma mensagem para sair às 23h — o silêncio que a varredura
respeitou, furado pelo clique. `quandoSai` calcula a partida no momento da
aprovação, e é a mesma hora que a tela mostra: "Sai amanhã às 08:00".

Os trinta segundos entram **antes** da checagem de horário. Sem isso, aprovar às
20h59m45s daria partida às 21h00m15s, dentro do silêncio, pela porta dos fundos.
Tem teste, e a mutação que inverte a ordem fica vermelha.

### Rule 8 aplicada à força

A primeira versão punha coluna e restrição na mesma migração, e falhou contra as
linhas que o código antigo já tinha enfileirado sem `send_after` — exatamente o
que o ciclo adiciona/preenche/restringe evita. Virou `0026` (coluna, backfill,
índice) e `0027` (a restrição, com `not valid` seguido de `validate` para não
segurar `ACCESS EXCLUSIVE` na tabela que mais cresce).

A tentativa falhada deixou o template do shard com a restrição e a clínica sem —
divergência entre os dois, que é o que o teste de dump existe para pegar.

`migrate.integration.test.ts` também precisou aprender a sabotar **restrição**:
ele descobre o que a última migração cria comparando o schema antes e depois de
rebobinar, e só sabia lidar com tabela e coluna. O terceiro passo do ciclo é
sempre uma migração que só restringe; vai se repetir.

### `revalidatePath` matava o desfazer

Recarregar a lista tirava o card aprovado de `lerRadar`, o componente desmontava,
e o botão que tinha acabado de aparecer ia junto. Quem mostra o desfecho é o
próprio card, que continua montado — a lista volta ao servidor quando a pessoa
navega, ou no desfazer, que precisa dela de volta.

### `Desfazer (28448s)`

Quando a mensagem é adiada para o dia seguinte, a janela é de horas, e a tela
mostrava a contagem exata em segundos: um número preciso e inútil. O relógio só
aparece abaixo de noventa segundos; acima disso é só "Desfazer", e o `setTimeout`
acorda de trinta em trinta em vez de mil vezes para redesenhar a mesma palavra.

### O portão passou a entregar o fuso

`comClinica` dava `(tx, ctx)`. Quem precisava da hora local abria um `withTenant`
próprio para alcançar `loc.timezone` — um caminho paralelo ao portão, que é como
o portão deixa de ser o único caminho. Agora é `(tx, ctx, loc)`.

### As outras três

O nome do card virou link para a ficha; as retidas pelo teto aparecem também
quando há cards na tela; e o R$ do cabeçalho diz que é soma de valor × chance —
era o único número da tela sem a conta à mostra, numa tela cuja regra é que todo
número mostra de onde saiu.

## O remetente (2026-08-25)

`send_after` era obedecido por ninguém: a mensagem ficava enfileirada para
sempre, e o Radar era uma lista de intenções. `tools/remetente` é o consumidor
que faltava — o terceiro depois de `tools/acervo` e `tools/noite`, pelo mesmo
motivo e no mesmo formato.

Quase tudo já existia: a porta `MessagingChannel`, os dois adaptadores, a rampa
de aquecimento, `podeEnviar`, `contabilizarEnvio`, `suspenderCanal`. O que
faltava era a consulta da fila e o laço.

### O interruptor

**Sem `PELEVIA_ENVIO_REAL=sim`, nada sai.** O processo lê a fila, aplica todas as
regras, escreve no log o que teria mandado, e não toca no canal.

Não é excesso de zelo: a base de desenvolvimento desta máquina tem mil trezentos
e vinte e oito telefones de pessoas de verdade, importados do Belle. Um
`start` distraído com um canal conectado por engano manda WhatsApp para todas
elas. Não existe desfazer, e nenhuma linha de log conserta.

A variável é de ambiente e não configuração de clínica de propósito: quem opera
o processo é quem decide, e a decisão fica onde o processo sobe.

### O que só apareceu testando

**Telefone nenhum estava em E.164.** 1.328 de 1.328. A coluna se chama
`phone_e164` e o próprio `normalizePhoneBR` diz "normalizado na escrita,
sempre" — a importação do Belle simplesmente não o chamava. Nada reclamava
porque nada lia o telefone ainda; quem reclamaria é o WhatsApp, na primeira
mensagem, com `numero_invalido`. E o remetente tiraria cada mensagem da fila
achando que o número é ruim.

O conserto é uma linha na importação. A reimportação arrumou 1.226 — ela é
reentrante por desenho, e `preserva: true` em `phone_e164` faz o valor novo
sobrescrever o velho.

**Sobraram 102, e eles são uma decisão, não um bug.** São celulares de antes do
nono dígito: `(62)9101-6080`. `normalizePhoneBR` recusa de propósito, e o
comentário dele explica: "não dá para completar sozinho, porque nem todo DDD
ganhou o 9 na mesma data". Completar é mecânico hoje — a migração da ANATEL
terminou em 2016 — mas é uma decisão sobre mandar mensagem para 102 pessoas
reais, e quem escreveu a regra escolheu não chutar. Fica registrado, não feito.

### O que ainda falta

`canalDaClinica` devolve `null`: montar o adaptador a partir de
`channels.credentials` exige resolver o segredo pelo gerenciador, como
`motorDaClinica` faz para o modelo. Está explícito e vazio em vez de um `TODO`
escondido — e enquanto devolve `null`, o processo roda em ensaio.

Falta também o template da Meta. Fora da janela de 24h ela exige um, e o
remetente manda `template: null`: o adaptador oficial recusa com
`template_nao_aprovado` e a mensagem sai da fila com o motivo na tela. É melhor
que mandar texto livre e a conta ser suspensa.

## O WhatsApp por QR, de verdade (2026-08-25)

O adaptador estava inteiro e testado desde a Task 20, o processo em volta também
— e `abrirSocket` estourava uma exceção dizendo "ainda não implementado". Três
coisas faltavam, e a terceira não era digitação.

### 1. A biblioteca, e uma surpresa na instalação

Baileys é a **única** dependência não oficial do sistema. A versão que o `pnpm`
recusou instalar foi a estável: `baileys@6.7.24` depende de `libsignal` **por
git**, e a política de cadeia de suprimentos do repositório bloqueia
subdependência exótica. Não é excesso de zelo — dependência de git não tem
versão imutável nem procedência.

A `7.0.0-rc14` resolve tudo pelo registro (`libsignal@^6`,
`whatsapp-rust-bridge` em WebAssembly) e é o que a `latest` aponta; a linha 6.x
virou `legacy`. É um *release candidate*, e ficou **fixada sem `^`**: biblioteca
que reimplementa protocolo fechado não recebe atualização automática às três da
manhã.

Os dois `allowBuilds` que o `pnpm` pediu ficaram em `false`, com o motivo
escrito: o `prepare` do Baileys compila o TypeScript dele e só vale para
instalação a partir do git — o pacote do registro já vem com `lib/` pronto; o
`postinstall` do `protobufjs` só imprime um aviso sobre versionamento.

### 2. Ninguém mostrava o QR

Quem gera o código é a biblioteca, dentro de `tools/qr-worker`. Quem precisa vê-lo
é a dona da clínica, em `/canais`. São processos diferentes, e o único lugar que
os dois alcançam é o banco: `channels.pairing_code` mais a validade.

Três decisões dentro dessa:

- **A validade é conferida pelo relógio do banco.** Comparar no Node usaria o
  relógio de outra máquina, e essa diferença já custou vinte minutos de
  depuração neste projeto uma vez.
- **A tela recebe a imagem, nunca o código.** Quem lê o código entra na conta de
  WhatsApp da clínica; o código cru no HTML é o código no cache do navegador e
  em toda extensão instalada. O desenho sai no servidor, como PNG embutido.
- **PNG e não SVG**, porque SVG teria que ser injetado como HTML na página. Uma
  porta dessas aberta numa tela de configuração não se paga por um desenho de
  quadradinhos.

### 3. O envio não chegava no QR — e esse era o furo

`tools/remetente` lia a fila **no processo dele**. O socket do QR vive noutro.
Um não alcança o outro: `canalDaClinica` nunca teria como montar um canal de QR,
e a fila de uma clínica de QR ficaria cheia para sempre — sem erro, sem log, sem
nada indicando o motivo.

Copiar o laço para o outro processo era a saída óbvia e a errada: duas cópias
divergem, e a que divergisse seria a que deixa de conferir a rampa. O laço virou
`packages/envio`, e cada processo traz o canal que sabe construir. O remetente
**pula** as clínicas de QR, e é por isso que `canalConectado` passou a devolver
a espécie.

Um efeito de ter juntado: o ritmo estava sendo aplicado **duas vezes**. O
remetente dormia entre mensagens e o adaptador de QR dorme de novo dentro de
`enviar` — o intervalo real era o dobro do sorteado. Agora o ritmo é só do
adaptador, que é quem tem o número em risco.

### O que só apareceu ao escrever o socket

**`sendMessage` para um número sem WhatsApp não estoura.** Ele simplesmente não
chega. A mensagem seria marcada como enviada e a cliente nunca receberia nada. O
socket confere com `onWhatsApp` antes — e o JID que volta é o canônico, o que
resolve de graça o nono dígito nos 102 números de antes de 2016.

Para essa recusa sobreviver, o adaptador precisou deixar `ChannelError` do socket
**passar direto**: ele reembalava tudo como `provedor_indisponivel`, que é
temporário, e a fila tentaria para sempre contra um número que nunca vai receber.

**A rampa começava no cadastro, não na conexão.** `live_since` era `current_date`
no `insert`. Cadastrar hoje e escanear na semana seguinte daria sete dias de vida
a um número que nunca mandou nada, e o primeiro dia dele seria autorizado a cento
e cinquenta mensagens em vez de dez. Agora nasce nulo e é carimbado em
`marcarConectado`, com `coalesce` — reconectar depois de uma queda não pode zerar
a rampa de um número de trinta dias.

**Desde a versão 7 o WhatsApp identifica parte das conversas por LID**, não por
telefone. Um "PARE" vindo por LID chegaria com um identificador que não existe em
`clients.phone_e164` e seria descartado em silêncio. O socket resolve pelos dois
caminhos: `remoteJidAlt` quando vem, o mapa da biblioteca quando não vem.

**O laço drenava a fila com o socket caído.** Cada mensagem virava erro
temporário, voltava para a fila e escrevia uma linha — vinte linhas a cada quinze
segundos enquanto a internet da clínica estivesse fora. Foi o que motivou o
`aoFechar`, separado do `aoDesconectar` que é do adaptador: um decide suspender,
o outro só avisa que agora não dá.

### O que ainda falta

A sessão fica em **disco**, por `useMultiFileAuthState`. Quem tem a pasta tem a
conta de WhatsApp da clínica. Está no `.gitignore` e deveria estar em volume com
permissão restrita. Guardar no Postgres, cifrado, é o certo quando houver várias
clínicas num processo só — hoje é um processo por número.

`canalOficialDaClinica` continua devolvendo `null`, pelo mesmo motivo de antes:
falta resolver `channels.credentials` pelo gerenciador de segredo.

**Nada foi enviado.** `PELEVIA_ENVIO_REAL` nunca foi ligado, nenhum número foi
pareado, e o corpo de regressão não toca em rede.
