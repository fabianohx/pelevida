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
13. **Arquivo `"use server"` só exporta função async.** `pnpm lint:use-server` recusa o resto. Exportar uma constante compila, passa no lint do TypeScript e derruba a página.

## Ao mexer em tela

- `DESIGN.md` é a autoridade visual. `PRODUCT.md` dá tom, usuários e anti-referências.
- Canvas branco, Rausch `#ff385c` como voltagem única, raio 8/14/20/32/pílula, **uma** sombra no sistema inteiro, pesos de display em 500 e 600.
- Gráfico usa a paleta validada em ordem fixa: `#ff385c` · `#2b6fd4` · `#00a396` · `#b57b00` · `#8b3fd4`. Nunca ciclar, nunca eixo duplo.
- Depois de mexer em `core.css`, rode `python3 .fabs-orch/design/build.py` e **abra no browser antes de dizer que está pronto**. Três versões do mockup foram publicadas com bug porque não olhei — e depois o app inteiro, com 1441 testes verdes: `theme.css` apaga a escala padrão do Tailwind, então classe fora do vocabulário não falha, só não pinta. `pnpm lint:tokens` agora recusa, mas ele não vê layout. Abrir a tela continua sendo o único jeito.
- **Rodar o app pede banco migrado.** `set -a; . ./.env.dev; set +a`, depois `db:bootstrap`, `db:migrate`, `db:migrate:tenants` (uma versão por vez — o guarda-corpo online-safe recusa pular), `db:seed`, `db:seed:agenda`, `db:seed:comercial`. Sem o comercial, Radar, Caixa, Estoque e Relatórios abrem vazios e não dá para distinguir o desenho certo de uma consulta quebrada.
- **Tela nova entra pelo catálogo do trilho**, `apps/web/app/(app)/_components/shell/modelo.ts`. Rota sem entrada lá é rota que ninguém alcança clicando, que foi o que aconteceu com Caixa, Estoque e Piloto. `pnpm lint:trilho` compara o catálogo com os diretórios de rota e recusa os dois desencontros.

## Ao trazer dado de sistema antigo

`packages/core/src/importacao/`, `packages/tenancy/src/importacao-repo.ts` e a
tela `/inicio/importar`.

- **O Belle não tem API de leitura.** Reconferido em 2026-08-24: todas as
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

Não existe middleware. A autenticação do `apps/web` mora no layout de
`app/(app)/`, e **tudo fora desse grupo é servido sem sessão**. `pnpm
lint:rota-publica` tem a lista fixa do que pode ser público, com o motivo de
cada uma; acrescentar é uma decisão escrita, esquecer é um erro que o CI pega.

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
  Cinco das doze regras julgam sem ver o texto. Sem ele, a primeira noite de
  verdade escreveu 324 mensagens para bloquear as 324: 5 minutos e dinheiro.
  Com ele, 3 segundos. Não é bypass — o pré-filtro só sabe dizer "não", e quem
  passa enfrenta as doze depois de composto.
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
