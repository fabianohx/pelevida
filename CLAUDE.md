# Pelevia

SaaS multi-clínica para estética avançada no Brasil. Planejamento fechado, código ainda não começou.

**Antes de qualquer coisa, leia `.fabs-orch/README.md`.** Ele tem a ordem de leitura, o estado atual e o próximo passo.

## O que é

Concorrentes (Belle, Trinks, Boulevard) são **arquivos**: guardam o que aconteceu. Pelevia é um **motor**: lê o que aconteceu e empurra a próxima ação.

**Desde 2026-08-21 o motor não é o produto inteiro — é o primeiro morador dele.** O produto é uma **base de IA**: acervo por clínica (links, documentos, prompt-mestre) mais agentes que atuam sobre o sistema. O motor noturno é o agente embutido, versionado e preso a um corpo de regressão. A clínica monta os dela em cima, dentro de trilhos que não consegue alargar.

Todo módulo existe por um de dois motivos: a clínica não opera sem ele, ou ele alimenta a base de IA. Nenhum existe porque o concorrente tem.

## Regras que valem em todo commit

1. **Nenhum acesso a banco fora de `packages/tenancy`.** Uma regra de lint quebra o build.
2. **`SET LOCAL` dentro de transação explícita, sempre.** `SET` sem `LOCAL` sob PgBouncer em modo transação vaza dado entre clínicas em silêncio.
3. **Token primeiro, componente depois.** `.fabs-orch/design/core.css` é a fonte da verdade do visual.
4. **Toda mensagem passa pelo guarda-corpo, inclusive as automáticas.** Sem parâmetro de bypass.
5. **O filtro de privacidade roda antes da chamada ao modelo.** Tratamento sensível nunca entra no prompt.
6. **Autonomia é por tipo de mensagem.** Dinheiro, resultado clínico e reclamação ficam travados para sempre.
7. **Evento do Google nunca vira cliente nem atendimento.** Entra só como bloqueio.
8. **Migração é online-safe**: adiciona, preenche, restringe — em três releases, nunca em uma.
9. **O filtro de privacidade roda também na porta do acervo.** Documento subido pela clínica é caminho novo até o modelo. Classifica na entrada; nada vira recuperável antes disso.
10. **Prompt não concede autonomia.** Autonomia é da plataforma, por tipo de mensagem. Prompt de clínica mandando "envie sem perguntar" não faz nada.
11. **Capacidade de agente é concedida e auditada, uma a uma.** Não existe `message.send`: agente redige, o guarda-corpo decide se sai.
12. **O agente revisor só subtrai e reordena.** Não inventa oportunidade nem mexe no valor em R$. A regra é o **tipo**, não o prompt: `ReviewVerdict` não tem campo onde escrever uma oportunidade nova.
13. **Arquivo `"use server"` só exporta função async.** `pnpm lint:use-server` recusa o resto. Exportar uma constante compila, passa no lint do TypeScript e derruba a página. Aconteceu duas vezes, e na segunda a trava **pegou** — quem não viu fui eu, filtrando a saída do `pnpm lint` com `grep error`: a mensagem dela não tem essa palavra, e saída vazia parece sucesso. **Leia o lint inteiro.**

## Ao mexer em tela

- `DESIGN.md` é a autoridade visual. `PRODUCT.md` dá tom, usuários e anti-referências.
- Canvas branco, Rausch `#ff385c` como voltagem única, raio 8/14/20/32/pílula, **uma** sombra no sistema inteiro, pesos de display em 500 e 600.
- Gráfico usa a paleta validada em ordem fixa: `#ff385c` · `#2b6fd4` · `#00a396` · `#b57b00` · `#8b3fd4`. Nunca ciclar, nunca eixo duplo.
- Depois de mexer em `core.css`, rode `python3 .fabs-orch/design/build.py` e **abra no browser antes de dizer que está pronto**. Três versões do mockup foram publicadas com bug porque não olhei — e depois o app inteiro, com 1441 testes verdes: `theme.css` apaga a escala padrão do Tailwind, então classe fora do vocabulário não falha, só não pinta. `pnpm lint:tokens` agora recusa, mas ele não vê layout. Abrir a tela continua sendo o único jeito.
- **Rodar o app pede banco migrado.** `set -a; . ./.env.dev; set +a`, depois `db:bootstrap`, `db:migrate`, `db:migrate:tenants` (uma versão por vez — o guarda-corpo online-safe recusa pular), `db:seed`, `db:seed:agenda`, `db:seed:comercial`. Sem o comercial, Radar, Caixa, Estoque e Relatórios abrem vazios e não dá para distinguir o desenho certo de uma consulta quebrada.
- **Tela nova entra pelo catálogo do trilho**, `apps/web/lib/trilho.ts`. Ele tem três: `TRILHO`, o menu da clínica; `OFICINA`, o menu de fora da oficina de agentes; e `SECOES_DO_AGENTE`, as seções de dentro de um agente — com href de **template** (`/agentes/[id]/regras`), porque o template é o nome do diretório e é o que deixa o lint comparar sem exceção. Rota sem entrada num dos três é rota que ninguém alcança clicando, que foi o que aconteceu com Caixa, Estoque e Piloto. `pnpm lint:trilho` compara o catálogo com os diretórios de rota dos grupos autenticados e recusa os dois desencontros.

## Ao trazer dado de sistema antigo

`packages/core/src/importacao/`, `packages/tenancy/src/importacao-repo.ts` e a
tela `/inicio/importar`.

- **O Belle não tem API de leitura.** Reconferido em 2026-08-24 e em 2026-12-12: todas as
  integrações dele são de entrada. O que sai é Excel. Não prometa chave de API.
- **A chave de reconciliação é `source` + `external_id`**, com índice único
  **parcial**. `on conflict` sobre índice parcial exige repetir a condição.
- **Adoção de ficha existente é por CPF, nunca por nome.** Duas Marias Silva é o
  caso comum, e fundir duas fichas leva o prontuário junto.
- **Nome envelhece, CPF não.** O nome mais recente é o certo; uma linha nova sem
  CPF não sabe mais que uma velha com CPF, ela só não traz a coluna.
- **A desduplicação de CPF só conta como dono quem já veio da origem** — senão
  ela rouba a linha que a adoção ia reivindicar.

`tmp/spreadsheets/` tem exports reais e é onde os quatro defeitos acima
apareceram depois de o corpo de regressão passar verde. Rode contra eles.

## Ao mexer em campo personalizado da cliente

`packages/core/src/registry/campos.ts`, `packages/core/src/engine/campos-no-prompt.ts`
e `packages/tenancy/src/campos-repo.ts`. Quatro coisas que parecem detalhe e não são:

- **Campo personalizado vai ao modelo, e a trava é por campo.** `agent_visible`,
  padrão falso. Mesmo liberado, o valor passa pela lista de termos sensíveis
  antes da chamada — regra 5 — e o rótulo passa junto, porque ele também é
  escrito no prompt. Campo `clinical` nunca vai, e o par é proibido por `check`.
- **`clinical` é filtro de consulta, não de tela.** O valor de um campo clínico
  não sai do Postgres para quem não tem `clinical.read`.
- **O valor mora em `client_field_values`, uma coluna por tipo.** Um `check`
  garante que só uma está preenchida e um gatilho garante que é a que o tipo do
  campo pede — o `check` sozinho não consegue, porque o tipo está na outra tabela.
- **Trocar o tipo é migração de dado**, com prévia e confirmação. A gravação
  apaga tudo, troca o tipo e reinsere o que converteu; sem apagar, a linha de
  quem não converte sobrevive na coluna errada e a leitura a esconde.

Antes de ligar campo personalizado à **pontuação** do motor, leia a decisão de
2026-08-23 em `DECISOES.md`.

## Ao criar migração de clínica

- **Migração cria estrutura. Não semeia dado.** `pnpm lint:migracao` recusa
  `insert into` em `packages/db/migrations/`. Schema provisionado tem que
  nascer vazio: com uma linha semeada dentro, restaurar um export bate no
  `unique` dela, e a saída seria apagar tabelas que são append-only por
  gatilho. A primeira linha nasce no primeiro uso — veja
  `garantirAgenteEmbutido` — ou no caminho de escrita da tela.
- **Uma versão por vez**: `pnpm db:migrate:tenants <versao>`. O guarda
  online-safe recusa pular.

## Ao mexer na base de IA

`.fabs-orch/research/DECISOES.md`, terceira rodada, é onde a tese virou e onde os cinco
trilhos novos estão justificados. Leia antes de mexer em `packages/core/corpus/` ou
`packages/core/agents/`.

Duas coisas que parecem detalhe e não são:

- **`knowledge_chunks.privacy` é desnormalizado de propósito.** Recuperação é o caminho
  mais quente e é onde o erro é invisível. Segurança tem que ser propriedade da linha
  selecionada, não de uma linha que ela faz join — assim um join esquecido não vaza.
- **A lista de termos sensíveis é uma só**, importada pelo classificador de ingestão e
  pelo filtro de composição. Duas listas divergem, e a que diverge é sempre a que
  ninguém está lendo.

## Ao mexer em consentimento de contato

`packages/core/src/privacy/consentimento.ts` é a **regra** — quem pode receber
mensagem, e em que ordem os bloqueios valem. `link-de-consentimento.ts` é o
outro lado: como alguém que ainda não autorizou passa a ter autorizado. Os dois
se encontram em `clients.consent_contact`, e só o link a escreve.

- **Consentimento não se importa nem se assume.** O Belle não exporta a coluna,
  então a base chega inteira sem ela. Não existe botão honesto de "marcar todo
  mundo"; existe perguntar.
- **`opted_out_at` não volta a nulo** — um gatilho de `0018_channels` recusa. O
  "sim" de um link antigo é registrado e **não** desfaz um opt-out posterior;
  `podeReceberMensagem` põe opt-out acima de tudo, e a página confirma o que de
  fato vale.
- **Recusa vira opt-out, não ausência de consentimento.** Sem consentimento é
  "ainda não perguntamos" e permite perguntar de novo; opt-out é "ela disse
  não".
- **O token é guardado como resumo**, nunca cru: link aparece em log, em
  histórico e na prévia do WhatsApp. Ele sai para a planilha uma vez e morre com
  o request — por isso gerar e exportar são o mesmo clique.
- **A página pública não mostra nada da pessoa, nem o primeiro nome.** Link é
  encaminhado.

## Ao criar rota nova em `apps/`

Não existe middleware. A autenticação do `apps/web` mora no layout de cada
**grupo de rota** — hoje `app/(app)/` e
`app/(agentes)/` —, e **tudo fora de um grupo autenticado é servido sem
sessão**. Grupo novo sem `exigirClinica` no layout publica o módulo inteiro na
internet, e o sintoma é silêncio: a página funciona. `pnpm lint:rota-publica`
tem a lista fixa do que pode ser público, com o motivo de cada uma; acrescentar
é uma decisão escrita, esquecer é um erro que o CI pega.

## Ao mexer no card do Radar

`apps/web/app/(app)/radar/card.tsx`, e a evidência vem de
`packages/core/src/engine/fatos.ts`.

- **A evidência é par, nunca parágrafo.** `última visita: há 146 dias` pode ser
  conferido; a mesma informação dentro de uma frase só pode ser acreditada. Um
  `evidence` com uma chave só e um texto dentro renderiza — foi assim que a
  primeira noite de verdade botou oito linhas antes do primeiro botão.
- **A evidência do card e os fatos do modelo saem da mesma fonte**, e é
  propriedade, não coincidência: o que a clínica lê é o que o modelo leu. A
  exceção é o gasto do ano, que entra só no card — `FATOS_PROIBIDOS` vale para
  o que **sai** da clínica, e a dona vê o gasto da própria cliente.
- **A nota do revisor é campo próprio** (`ItemDaFila.nota`), não colada na
  explicação. Colada, o card repetia a régua com maiúscula diferente.
- **Classe fora do vocabulário não falha, só não pinta.** `rounded-t-[1px]` num
  gráfico de barras passou no typecheck e sumiu na tela; `pnpm lint:tokens`
  recusa. Se o valor não está na grade, use `0`.
- **Crase dentro de template literal fecha a string.** Aconteceu três vezes num
  dia — em comentário de SQL e em prompt de agente. Se o texto precisa citar um
  identificador, cite com aspas.

## Ao mexer na oficina de agentes

`apps/web/app/(agentes)/` é um módulo com **casco próprio**: layout, trilho e
barra de topo dele, e o menu da clínica sai de cena enquanto se está dentro. Ele
tem dois níveis — a frota (`/agentes`) mais o canal (`/whatsapp`), e as cinco
seções de dentro de um agente: Configuração, Conhecimento, Jeito de falar,
Regras, Ensaio.

- **O grupo é autenticado pelo layout dele.** `(agentes)/layout.tsx` chama o
  portão por `estadoDaOficina`, e `(agentes)` está na lista fixa de
  `check-rota-publica.py` com esse motivo escrito — e o script **confere** o
  layout. Sem isso o módulo inteiro é servido sem sessão, e a página funciona
  igual.
- **Os três catálogos moram em `apps/web/lib/trilho.ts`**, não dentro do
  módulo. É onde `check-trilho.py` procura href — catálogo escondido na pasta do
  módulo daria de volta a tela órfã, com endereço melhor.
- **Um agente atende o canal, e é o banco que garante.** `serves_channel` com
  índice único parcial (`0036_frota`). Até `0036` a unicidade era do **papel**;
  ela mudou de coluna porque a invariante nunca foi "um agente", foi *uma voz no
  mesmo número*. `escolherQuemAtende` faz duas escritas — apaga todos, marca um
  — porque um `update` só (`set serves_channel = (id = $1)`) corre contra o
  próprio índice: o Postgres confere linha a linha dentro da instrução.
- **O texto e o interruptor são duas escritas.** `salvarAgenteDeConversa` só
  toca no nome e no prompt; `ligarAgente` só toca no `enabled`. Enquanto eram um
  `update` só, corrigir uma vírgula em Configuração desligava o agente, porque o
  formulário carregava o estado que estava na tela.
- **O canal do WhatsApp mora fora dos agentes, e é da clínica inteira.** O motor
  noturno sai pelo mesmo número, com a mesma rampa e a mesma lista de quem pediu
  para sair. É por isso que `/whatsapp` fica na raiz do grupo e não em
  `/agentes/…` — e também para não competir com o segmento dinâmico.
- **`lerFrota` já traz as contagens por agente.** Uma consulta com subconsultas,
  e é ela que alimenta o trilho, a lista e o rodapé. Havia uma
  `prontidaoDoAgente` fazendo o mesmo; duas consultas para os mesmos três
  inteiros divergem, e a que diverge é a que ninguém está lendo.
- **`estadoDaOficina` não devolve a lista de canais.** Ele roda sob
  `agents.read`; o número, o aceite de risco e a rampa são de quem tem
  `clinic.settings`, e a tela de WhatsApp relê por conta própria. O que sai
  daqui é só o booleano que o trilho escreve.

## Ao mexer nas regras de um agente

`packages/core/src/agents/regras.ts` é a lista pura; `agent_rules` guarda; o
painel em `agentes/[id]/regras/painel.tsx` aparece **duas vezes** — na seção e ao
lado da conversa no Ensaio.

- **Linha, e não parágrafo.** É a mesma razão pela qual a evidência do card do
  Radar é par: o que liga e desliga sozinho pode ser comparado. Editar um
  parágrafo responde "a resposta mudou"; desligar uma linha responde *qual
  frase* mudou a resposta.
- **Desligar não apaga.** A regra desligada é o outro lado do experimento, e
  apagá-la obrigaria a redigitá-la para voltar atrás.
- **Elas entram no prefixo estável do prompt**, entre o prompt do agente e o
  guia de estilo. Estáveis entre um turno e o seguinte, e é isso que as mantém
  no cache — nos modelos 5.6, gravar cache é pago, e um bloco variável ali
  dentro dobra a conta da conversa inteira em silêncio.
- **Regra não concede autonomia** (regra 10). `plano.autonomia` sai de
  `classificarAssunto`, que não lê uma linha desta tabela; e os
  `TRILHOS_DA_PLATAFORMA` entram **depois** de tudo que a clínica escreveu, o que
  resolve por ordem o "don't" que contradiz um trilho. Há teste para os dois, com
  a frase mais descarada que deu para escrever.
- **O teto é de custo**, não de arrumação: elas vão em toda mensagem, e o que
  vai em toda mensagem é pago em toda mensagem.

## Ao mexer no replay do ensaio

`reexecutar`, em `agentes/[id]/actions.ts`.

- **Cada pergunta roda contra o histórico original.** É a escolha de
  `tools/comparar`, e pelo mesmo motivo: se as respostas novas alimentassem a
  janela, os dois lados divergiriam no segundo turno e uma diferença no oitavo
  seria indistinguível de uma consequência do segundo.
- **A janela inclui a mensagem do turno**, como a tela faz — ela grava o que a
  cliente escreveu antes de ler a conversa. Sem isso a comparação desliza um
  turno e continua plausível, respondendo à pergunta anterior. Foi o primeiro
  defeito de `tools/comparar`.
- **Ele não grava conversa e grava `agent_runs`.** O ensaio fica como estava; o
  custo é real e sai do teto do atendimento, e custo que não aparece é custo que
  ninguém corrige.
- **Vetoriza fora da transação, busca dentro, chama o modelo fora.** Os três
  tempos. Um turno por transação eram oito conexões concorrentes para ler as
  mesmas quatro linhas.
- **O que fica de fora do teto é dito na tela.** Corte silencioso lê-se como
  "rodou tudo", e aí a conclusão é sobre um trecho que ninguém rodou.

## Ao mexer no agente de atendimento

`packages/core/src/atendimento/` é o núcleo puro,
`packages/tenancy/src/agente-repo.ts` cuida da frota e das regras,
`packages/tenancy/src/conversa-repo.ts` da conversa e do estilo, e as telas são o
módulo **oficina de agentes**, em `apps/web/app/(agentes)/`. **Nada do ensaio
envia mensagem**; o WhatsApp é a fase 2.

- **Ele conversa e escala. Só isso.** Zero capacidade concedida: não lê agenda,
  não lê cadastro, não marca. `executarFerramenta` estoura de propósito, como no
  gestor. Quando alguma ferramenta entrar, ela entra pelo catálogo de
  `capability.ts`, uma a uma — não por prompt.
- **A classificação do assunto é determinística e roda antes do modelo.** Lista
  fechada em `assunto.ts`, no molde de `atalho/intencoes.ts`. Dinheiro, resultado
  clínico, reclamação e termo sensível **escalam sem chamar o modelo** — regra 5
  e, de quebra, a lição do pré-filtro: compor para bloquear depois é pagar token
  para produzir nada.
- **Pedir garantia é assunto clínico, não conversa fiada.** "Você me garante que
  fica bom?" escala. Deixar o modelo responder e barrar depois é o agente ficar
  mudo na pergunta que mais importa, e expectativa quem responde é gente.
- **As regras de conteúdo do guarda-corpo são uma lista só.** `regrasDeConteudo`
  em `engine/guarda-corpo.ts` serve o motor noturno e o atendimento. O que o
  atendimento **não** herda é o contexto — consentimento, horário de silêncio e
  duplicata são de quem escreve primeiro, e aqui quem escreveu primeiro foi a
  cliente.
- **O agente não pode dizer que fez.** `no_action_claim` barra "já agendei",
  "marquei", "enviei". Ele não tem como ter feito, e a clínica só descobriria no
  dia seguinte, com a cadeira vazia.
- **Uma frota**, não um agente só — desde `0036`. O que continua único é quem
  atende o canal. Nenhum deles aparece em `/piloto/agentes`: `lerAgentes` filtra
  `role = 'geral'`, senão a mesma linha teria duas telas escrevendo nela.
- **A tela segue os três tempos da noite**: lê numa transação, chama o modelo
  fora dela, grava noutra. A conversa mora no navegador; o rastro que interessa
  (tokens, custo, veredicto) vai para `agent_runs` e aparece em Execuções.

## Ao mexer na memória do atendimento

`packages/core/src/atendimento/memoria.ts` decide o que vai literal e o que vira
resumo; `conversations` e `conversation_messages` guardam. Três camadas, e cada
uma resolve uma coisa que as outras não resolvem:

- **A conversa de agora vai literal, inteira.** Recuperar "os trechos mais
  parecidos" da conversa em curso faz o agente perder o fio no meio da frase.
  O teto é de **token**, não de turno: doze turnos não sabe se está cortando um
  "ok" ou três parágrafos.
- **Teto e alvo são dois números de propósito.** A janela só desliza ao passar do
  teto e sobra o alvo. Um número só faria o resumo ser reescrito a cada mensagem
  pelo resto da conversa — uma chamada de modelo por turno, para sempre.
- **`summary_through` é o que impede buraco.** O resumo cobre até um ordinal e a
  janela começa no seguinte. Conversa levemente errada é o defeito que ninguém
  reporta porque ninguém percebe.
- **Resumir roda no motor barato**, responder no bom. Resumir é leitura; pagar o
  modelo caro por isso é gastar no que menos importa.
- **Só conversa encerrada vira memória longa.** Encerrar é um clique e um clique
  é uma decisão. Enquanto aberta, a conversa existe só para si mesma — o que
  também evita recuperar como história resolvida algo que ainda está em curso.
- **A recuperação é restrita ao `client_id`.** Contar a uma pessoa o que outra
  falou é o pior defeito possível deste produto, e ninguém percebe até acontecer
  com alguém conhecido. O `where` é a defesa e tem teste próprio.
- **A conversa morre com a cliente, nos dois caminhos da LGPD.** Conversa não é
  prontuário: não está sob a guarda de 20 anos do CFM, e anonimizar a ficha
  deixando o que a pessoa escreveu é fingir que apagou.

## Ao mexer no jeito de falar

`transcricao.ts` lê o export do WhatsApp, `anonimizar.ts` tira a pessoa do texto,
`guia.ts` destila. A tela é `/agentes/[id]/jeito-de-falar`.

- **Descrição de tom não é tom.** "Sou cordial e objetiva" produz um robô cordial
  e objetivo, que não é a atendente de ninguém. O que carrega o jeito de falar é
  o par pergunta/resposta — e sobretudo o par em que ela **diz não**.
- **O .txt cru nunca é gravado.** Ele é lido em memória, vira par anonimizado e
  morre com o request. Um export de WhatsApp no disco é a agenda da clínica no
  disco.
- **Anonimizar tem duas listas, e a diferença não é estilo.** De quem fala na
  conversa, procura-se cada parte do nome ("Oi Marina"); do cadastro, só o nome
  inteiro. Sem isso, uma cliente com "Bueno" no sobrenome apaga "Setor Bueno" do
  endereço da clínica — aconteceu na primeira conversa de verdade.
- **O arquivo não diz qual lado é a clínica.** Escolher errado ensina o agente a
  falar como a cliente, e o resultado ainda é um português razoável — ninguém
  notaria. Por isso a tela pergunta.
- **Mensagens seguidas do mesmo lado colapsam numa só.** Três balões são **uma**
  resposta; um exemplo por balão ensina a responder por fragmentos.
- **Exemplo ruim não é neutro — ele ensina.** Resposta curta demais, longa
  demais, com dado pessoal remanescente ou com assunto sensível é descartada.
- **Exemplo é de duas camadas, como o acervo.** `style_examples.agent_id` nulo é
  da clínica e chega a todo agente; preenchido é privado de um e soma. O filtro
  `(agent_id is null or agent_id = ...)` está em toda leitura de estilo — um
  exemplo que vaza de um agente para outro não falha nem aparece, ele só ensina
  o tom errado.
- **`pinned` é custo, não preferência.** Exemplo fixado entra no pedaço estável
  do prompt, que o fornecedor serve do cache; o recuperado por similaridade vem
  depois. Trocar a ordem dobra a conta da conversa inteira, em silêncio.

## Ao mexer no acervo

`packages/core/src/corpus/`, `packages/tenancy/src/corpus-search.ts`, tela `/base`.

- **A pergunta frequente é espécie, não tabela.** `faq` entrou no enum em `0035`
  e herda de graça o que uma tabela nova pediria de novo: classificação de
  privacidade, vetor, recuperação e o filtro de termo sensível. É o cadastro que
  responde a maior parte do que uma cliente escreve, e o único que a dona
  preenche sem procurar arquivo.
- **O par vai indexado com a pergunta junto**, e com os dois lados rotulados. A
  busca compara o que a **cliente escreveu** com o que está guardado, e quem se
  parece com "vocês abrem sábado?" é a pergunta, não o horário. Sem os rótulos, o
  trecho chega ao prompt como duas frases soltas e o agente responde com a
  pergunta.
- **A busca textual junta os termos com E.** `plainto_tsquery` transforma
  "oi! vocês abrem sábado?" em `oi & abrem & sáb`, e a FAQ que responde
  exatamente isso não casa porque não tem "oi" dentro dela. Uma saudação — que é
  como toda cliente começa — derrubava o acervo inteiro em silêncio, com o
  raio-x dizendo "não achou nada" sem dizer por quê. O atendimento passa o
  **vetor**; a busca textual é o caminho de quem não tem embedder.
- **A busca por vetor tem piso** (`LIMIAR_DO_ACERVO`). `order by ... limit 6`
  ordena, não julga: sem piso, uma clínica com uma FAQ só recebe essa FAQ em toda
  conversa, e trecho irrelevante no prompt é matéria-prima de resposta errada.

## Ao mexer no prompt do atendimento

A ordem em `corpus/assemble.ts` responde a duas exigências ao mesmo tempo, e as
duas empurram na mesma direção: **estável primeiro, variável depois, trilhos por
último**. Autoridade porque modelo pesa mais o que vem no fim; custo porque o
prefixo estável é servido do cache. `indiceDoPrimeiroVariavel` existe para o
teste que protege isso.

- **O atendimento tem motor e teto próprios.** `motorDoAgente` resolve em três
  degraus (agente → clínica → padrão da frota) e `LLM_ENGINE_ATENDIMENTO` aponta
  o da frota. Somar o custo da conversa ao do motor noturno faria a conversa da
  tarde apagar a varredura da madrugada.
- **A conversa roda em `gpt-5.6-luna` desde 2026-08-27**, medido contra o
  `gpt-5.4` em `tools/comparar`: empatou nos três roteiros e custou 36 vezes
  menos. O fator não é só o preço de tabela — os modelos 5.6 servem o prefixo
  estável do cache, e em turno quente a entrada nova cai de 1.077 tokens para
  três. Trocar de volta é uma linha; refazer a medição é o que custa.
- **Nos modelos 5.6, gravar cache é pago** (1,25× a entrada), e no 5.4 era de
  graça. A ordem dos blocos em `corpus/assemble.ts` sempre valeu pelo desconto
  de leitura; agora errá-la tem multa dos dois lados.
- **O que o agente lembra tem que caber numa frase que a dona leia.** O guia é
  editável e o raio-x do ensaio mostra quantas mensagens, quantos exemplos e
  quantas conversas antigas entraram. Memória que ninguém pode inspecionar não é
  auditável, e o que não é auditável ninguém corrige.

## Ao mexer no envio

`tools/remetente` consome a fila; `packages/core/src/engine/canal.ts` tem as
réguas; `packages/tenancy/src/canal-repo.ts` fala com o banco.

- **`PELEVIA_ENVIO_REAL=sim` ou nada sai.** A base de desenvolvimento tem 1.328
  telefones de pessoas de verdade. Sem a variável, o processo escreve no log o
  que faria e não toca no canal. Não há desfazer para uma mensagem enviada.
- **A rampa é conferida antes de ler a fila**, e o que sobra do dia é o tamanho
  do lote. Número novo mandando 200 no primeiro dia é banido no primeiro dia, e
  número de WhatsApp banido não volta.
- **O intervalo entre envios é sorteado**, nunca fixo: cadência exata é a
  assinatura que os detectores procuram.
- **Telefone é normalizado na escrita**, com `toE164BR`. A coluna se chama
  `phone_e164` e o nome é contrato. A importação do Belle não chamava, e 1.328
  fichas entraram como `(62)99299-6208` — nada reclamou porque nada lia o
  telefone ainda.
- **Recusa definitiva tira da fila, temporária deixa.** Deixar um número
  inválido na fila faz o remetente bater no mesmo erro para sempre.
- **O laço que drena a fila é um só** (`packages/envio`), e os dois processos o
  chamam. Ele **não** dorme entre mensagens: o ritmo é do adaptador de QR, que
  é quem tem o número em risco. Dormir nos dois lugares dobraria o intervalo.
- **Quem drena depende da espécie do canal.** O oficial é HTTP sem estado e o
  `tools/remetente` monta um a cada rodada; o de QR é um socket vivo dentro de
  `tools/qr-worker`, e o remetente não alcança esse socket — por isso ele pula
  as clínicas de QR. Enquanto isso não existia, a fila de uma clínica de QR
  ficava cheia para sempre e nada indicava o motivo.

## Ao mexer no WhatsApp por QR

`tools/qr-worker/src/socket.ts` é a única dependência não oficial do sistema
(Baileys). `main.ts` é o processo; o adaptador testado fica em
`packages/adapters/src/whatsapp-qr`.

- **A pasta da sessão vale a conta.** `useMultiFileAuthState` grava credenciais
  em disco, e quem tem a pasta tem o WhatsApp da clínica — o mesmo poder de
  quem escaneia o QR. `.qr-sessao/` está no `.gitignore`.
- **O QR passa pelo banco porque a tela está noutro processo.** Ele vive vinte
  segundos, é apagado quando a conexão abre, e a tela recebe a **imagem**, nunca
  o código: código no HTML é código no cache do navegador e em toda extensão
  instalada.
- **`live_since` é carimbado ao conectar, com `coalesce`.** Cadastrar hoje e
  escanear semana que vem daria sete dias de vida a um número que nunca mandou
  nada; e reconectar depois de uma queda não pode zerar a rampa de um número de
  trinta dias.
- **Confira `onWhatsApp` antes de mandar.** `sendMessage` para um número sem
  WhatsApp **não estoura** — a mensagem seria marcada como enviada e nunca
  chegaria. O JID que volta é o canônico, o que resolve de graça o nono dígito.
- **`ChannelError` vindo do socket passa direto pelo adaptador.** Reembalar tudo
  como `provedor_indisponivel` (temporário) faria a fila tentar para sempre
  contra um número que nunca vai receber.
- **Reconectar sim, deslogar não.** `logout` desconecta o aparelho no celular da
  clínica; `end` só fecha o socket. Problema nosso não pode custar um QR novo a
  ela.
- **`loggedOut` (401) não reconecta.** Insistir contra um número derrubado é o
  que transforma suspeita em banimento.

## Ao comparar dois modelos

`tools/comparar` roda os mesmos roteiros em dois motores e imprime as respostas
lado a lado. A conversa do atendimento é o lugar mais caro do produto — roda de
dia, por cliente — e a diferença entre um motor e outro é de cinco vezes.

    set -a; . ./.env.dev; set +a
    pnpm --filter @pelevia/comparar start [tenantId] [motorA,motorB]

- **O histórico é fixo e escrito à mão** (`roteiros.ts`). Se cada modelo
  conduzisse a própria conversa, eles divergiriam no segundo turno e um erro no
  turno 8 seria indistinguível de uma consequência do turno 2. As respostas
  canônicas não são geradas por nenhum dos dois: o histórico ficaria com a cara
  de um deles.
- **A janela inclui a mensagem do turno**, como na tela — que grava o que a
  cliente escreveu antes de ler a conversa. Sem isso a comparação desliza um
  turno e continua plausível, respondendo à pergunta anterior. Foi o primeiro
  defeito da ferramenta.
- **Metade do julgamento é código** (`atendimento/avaliacao.ts`): fato citado,
  Markdown que o WhatsApp não entende, resposta que o guarda-corpo recusaria,
  resposta longa demais. O tom não está lá de propósito — um número inventado
  para isso daria à comparação uma precisão que ela não tem.
- **Nada é gravado.** Sem `agent_runs`, sem conta do mês, sem conversa: o custo
  sai do catálogo, no relatório.

A primeira rodada achou um defeito que nenhum teste escrito à mão produziria: o
modelo barato copiou o **marcador** do exemplo de estilo e respondeu "Estamos na
[endereço]". Virou a regra `no_placeholder` do guarda-corpo.

## Ao rodar o motor

`tools/noite` é o processo, `tools/noite/src/varrer.ts` é a costura, e
`packages/tenancy/src/varredura-repo.ts` monta a entrada. Para ver a noite
agora, sem esperar as 3h:

    set -a; . ./.env.dev; set +a
    pnpm --filter @pelevia/noite agora [tenantId]

- **Três tempos, e a divisão não é estilo**: lê numa transação, pensa **fora**
  dela, grava noutra. Compor dezenas de mensagens são dezenas de chamadas de
  rede; transação aberta esse tempo segura uma conexão do pool por clínica.
- **`Promise.all` dentro de `withTenant` não paraleliza nada.** Uma transação é
  uma conexão; o driver serializa e avisa que vai parar de aceitar.
- **O pré-filtro do guarda-corpo roda antes do gestor e antes da composição.**
  Cinco das catorze regras julgam sem ver o texto. Sem ele, a primeira noite de
  verdade escreveu 324 mensagens para bloquear as 324: 5 minutos e dinheiro.
  Com ele, 3 segundos. Não é bypass — o pré-filtro só sabe dizer "não", e quem
  passa enfrenta as treze depois de composto.
- **O gestor lê no máximo 40 linhas** (`MAX_FILA_DO_GESTOR`). A fila inteira
  estourou o teto de token e a noite ficou sem revisão nenhuma.
- **Base importada do Belle não tem consentimento.** 1.365 de 1.378 clientes
  entram sem `consent_contact`, e o guarda-corpo bloqueia todos. Está certo;
  não "conserte" isso na importação.

## Ao mexer no motor

Leia `scripts/risco_queda.py` antes. Ele encerra uma lição que não é óbvia: a régua de "intervalo mediano entre visitas" não funciona para cliente de pacote intensivo, porque quem faz sessões em dias seguidos tem mediana de 1 a 2 dias e qualquer pausa normal vira alarme falso.

São **duas réguas**, não uma: ciclo clínico (biologia do procedimento) e comportamental (a relação esfriando). Elas respondem perguntas diferentes.

É também por isso que a **detecção continua determinística** mesmo depois de a base de IA
virar a tese: agente barato erra essa armadilha, e agente caro rodando por cliente toda
noite custa mais que a mensalidade. O agente entra depois da pontuação, sobre uma fila de
dezenas, onde julgamento vale mais que aritmética.

`tmp/spreadsheets/` tem exports reais do Belle e é o corpo de regressão. Paridade com o Python primeiro; melhoria nunca no mesmo commit.

## Tom do produto

Direto, adulto, sem entusiasmo de vendedor. Todo número mostra a conta. Estimativa é rotulada como estimativa. **Nunca promete resultado** — a Resolução CFM 2.336/2023 proíbe, e vale também para dado de exemplo em mockup.

## O projeto anterior

`PRODUCT.print.md`, `scripts/`, `output/` e `tmp/` são de outro projeto: os documentos impressos da Ludmilla. Continua vivo. Não misturar.
