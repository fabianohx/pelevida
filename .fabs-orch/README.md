# Pelevia — ponto de partida

SaaS multi-clínica para estética avançada. Planejamento fechado; o esqueleto do monorepo está de pé.

**Leia nesta ordem, sem pular:**

| # | Arquivo | O que responde |
|---|---|---|
| 1 | `PRODUCT.md` | Quem usa, que tom, o que o produto não é |
| 2 | `DESIGN.md` | A autoridade visual (design system do Airbnb) |
| 3 | `.fabs-orch/plans/PELEVIA_PLAN.md` | Por que existe, o que pesquisamos, as 10 fases |
| 4 | `.fabs-orch/specs/PELEVIA_SPEC.md` | Arquitetura, modelo de dados, testes |
| 5 | `.fabs-orch/tasks/PELEVIA_TASKS.md` | As 68 tasks com critério de aceite |
| 6 | `scripts/risco_queda.py` | Protótipo do motor. **Ler antes de portar** |

O `SINTESE.md` em `research/` guarda as cinco pesquisas de mercado com URLs, caso alguma decisão precise ser reaberta. `DECISOES.md` guarda o log de decisões com as ressalvas — **leia a terceira rodada antes de qualquer coisa**, é onde a tese virou.

---

## Estado

| | |
|---|---|
| Brainstorming, plano, spec, tasks | ✅ |
| Design system e mockup | ✅ publicados |
| Código | 🟢 **69/69 tasks, e a casca agora existe.** Em 22/08 o app foi aberto no navegador pela primeira vez e o que estava pronto era o miolo: 54 classes utilitárias apontavam para tokens inexistentes (`bg-brand`, `text-white`, `rounded-pill`, `mt-3xl`), então o Rausch nunca era pintado em lugar nenhum; o menu levava a um rascunho em vez do Radar; Caixa, Estoque e Piloto existiam fora do menu; e `lerExecucoes` lia seis colunas que não existem, deixando a tela de Execuções em 500 desde o dia em que foi escrita. Tudo corrigido, com o trilho do mockup (seletor de clínica, grupos, selos, rodapé de canal, barra de topo com a pílula de perguntar) e `tools/ci/check-tokens.py` como sétima trava. Dois critérios seguem em aberto e os dois precisam de gente: câmera no aparelho da clínica-piloto e a cronometragem do card do Radar com uma recepcionista de verdade. |
| Próximo passo | Piloto na clínica da Ludmilla: importar o Belle, conferir a classificação de privacidade e cronometrar o Radar |
| Replanejamento | ✅ 2026-08-21 — base de IA virou a tese, 11 tasks novas |

**Publicados:**
- Design system · https://claude.ai/code/artifact/3d4dfd5b-b0ce-4128-9bec-e32f5acf69a2
- Dez telas · https://claude.ai/code/artifact/ae290c28-7d7c-46a7-a707-07e2f8ab56c1

---

## Rodar

```bash
pnpm install
pnpm dev         # apps/web em :3000, tokens em /design
pnpm lint        # Biome + a checagem de fronteira de banco
pnpm typecheck
pnpm test        # Vitest, unitário e sem dependência externa
pnpm build       # nunca com o pnpm dev de pé: os dois escrevem apps/web/.next

pnpm db:up          # Postgres 16 de teste, na 55432
pnpm test:integration
pnpm db:migrate          # banco de controle
pnpm db:migrate:tenants  # fan-out pela frota, retomável
pnpm db:bootstrap        # cria os bancos de desenvolvimento
pnpm db:seed             # uma clínica, um login e o motor de IA padrão
pnpm db:seed:agenda      # um dia de agenda para conferir a tela
pnpm db:seed:comercial   # estoque, planos, vendas, oportunidades, campos da cliente

# Consentimento de contato: /privacidade, botão "Gerar links".
# Baixa uma planilha com um link por cliente; ela abre e decide. O link é
# público (/c/<clinica>/<token>) e o token só existe nessa planilha — o banco
# guarda o resumo dele.

# Trazer uma clínica de verdade do Belle: /inicio/importar, na tela.
# Roda quantas vezes quiser — a reconciliação é por `source` + `external_id`.
# Os exports de exemplo estão em tmp/spreadsheets/.

# O worker do acervo: pega fonte em `pending` e leva até `indexed`.
# Processo separado porque ingerir é lento (rede, corte, vetorização) e
# não pode acontecer dentro do ciclo de request.
pnpm --filter @pelevia/acervo start            # laço, acorda a cada 10s
pnpm --filter @pelevia/acervo start --uma-vez  # uma rodada e sai

# O remetente: consome a fila e envia pelo canal OFICIAL da clínica.
# Nasce em ENSAIO — sem PELEVIA_ENVIO_REAL=sim ele escreve o que faria e não
# manda nada. A base de desenvolvimento tem telefone de gente de verdade.
# Ele pula as clínicas de QR: aquele canal é um socket vivo noutro processo.
pnpm --filter @pelevia/remetente start

# O WhatsApp por QR: um processo por número, com a biblioteca não oficial
# dentro. Ele conecta, publica o QR em /canais e drena a fila desse número.
# Cadastre o canal em /canais primeiro (com o aceite de risco) e escaneie lá.
TENANT_ID=... QR_PHONE_E164=+5562999990000 pnpm --filter @pelevia/qr-worker start

# A varredura noturna: detecta, pontua, o gestor revisa, compõe, guarda-corpo,
# roteia e grava. `start` é o agendador (acorda de 10 em 10 min e roda quem
# está às 3h da manhã local); `agora` roda já, que é como se confere.
pnpm --filter @pelevia/noite start
pnpm --filter @pelevia/noite agora [tenantId]

# O desenvolvimento usa `pelevia_control_dev`, separado do banco de controle dos
# testes de integração — eles derrubam o schema do deles. Rodar a integração com
# o .env.dev carregado apagava a clínica de desenvolvimento inteira; hoje
# `vitest.integration.config.ts` recusa qualquer URL terminada em `_dev`.
pnpm db:down
```

**Teste de integração falha sem banco, de propósito.** Um teste que se pula sozinho
quando o Postgres não está lá é um teste que não existe. O CI sobe um `postgres:16`
como serviço e roda os dois conjuntos.

Um só linter: **Biome**. As duas regras que não se negociam moram em `biome.json`:
`packages/core` não importa framework nem banco, e ninguém importa `pg`/`kysely`
fora de `packages/tenancy` e `packages/db`. `tools/ci/check-db-boundary.sh` é o
grep redundante que pega `require` dinâmico e driver novo.

Os pacotes do workspace são consumidos como **TypeScript puro** — sem passo de
build por pacote. `pnpm build` é só o `next build`.

`packages/ui/theme.css` é o porte do `core.css` para `@theme` do Tailwind v4.
O `core.css` continua sendo a fonte da verdade dos **valores**; o `theme.css` só
decide o **nome** que cada um recebe dentro do Tailwind, e
`packages/ui/src/theme.test.ts` falha se os dois se separarem. A escala padrão do
Tailwind foi apagada, não sobrescrita: `rounded-2xl`, `shadow-lg` e `text-sm`
simplesmente não existem aqui. `/design` mostra os 60 tokens resolvendo.

Playwright está configurado mas fora do CI. Antes do primeiro `pnpm test:e2e`:
`pnpm exec playwright install`.

**Fornecedor de IA** (embedding decidido em 2026-08-23, chat em 2026-08-24; ver `DECISOES.md`):

| Variável | Para quê |
|---|---|
| `EMBEDDING_BASE_URL` · `EMBEDDING_MODEL` · `PELEVIA_SECRET_EMBEDDING` | OpenAI `text-embedding-3-small`. Escolha de **plataforma** |
| `LLM_ENGINE_PADRAO` | Qual linha de `llm_engines` atende quem tem `tenants.llm_engine_id` nulo |
| `LLM_ENGINE_ATENDIMENTO` | O motor da **conversa**, separado do padrão da frota. `openai-luna` desde 2026-08-27 |
| `PELEVIA_SECRET_OPENAI` | Chave do `secret_ref` do motor `openai-mini` — o padrão da frota |
| `PELEVIA_SECRET_ANTHROPIC` | Chave do `secret_ref` do motor `anthropic-haiku` |
| `STORAGE_DIR` | Onde os documentos do acervo são gravados. Disco, por enquanto |

O motor de chat é **por clínica e escolhido pela plataforma**: catálogo em
`llm_engines`, ponteiro em `tenants.llm_engine_id`, nulo caindo no padrão. Não
existe tela — a decisão 14 é preço único, e botão que gasta dinheiro da
plataforma não fica na mão de quem não paga a conta.

Dois adaptadores, e `kind` decide qual sai: `anthropic` (SDK) e `openai`, que é
o **formato** `POST /chat/completions` — o mesmo da OpenAI, do GLM, do Kimi e de
um servidor local. Trocar de fornecedor dentro do formato é mudar `base_url`. O
padrão da frota é `gpt-5.4-mini`; uma mensagem composta custa 0,029 centavo de
dólar, e o teto por clínica é de dois dólares por mês
(`TETO_MENSAL_MILLICENTS`).

A dimensão do embedding **não** é variável de ambiente. 1536 está no tipo e na
coluna; trocar de modelo é migração de schema mais reprocessamento do acervo.

---

## O produto em três frases

Belle, Trinks e Boulevard são **arquivos**: guardam o que aconteceu e respondem quando perguntados. Pelevia é um **motor**: lê o que aconteceu e empurra a próxima ação.

O motor tem duas camadas. **Piloto automático** carrega o previsível e roda invisível. **Radar** carrega o que exige julgamento, com teto duro de cinco cartões por dia — e encolhe com o uso, porque tipo aprovado sem edição dezenas de vezes desce para a camada automática e some da vista.

Nenhum dos 15 softwares internacionais pesquisados tem uma fila de ação diária priorizada. Esse vazio é a aposta.

**Revisado em 2026-08-21.** O motor deixou de ser o produto inteiro e passou a ser o
primeiro morador dele. O produto é uma **base de IA**: acervo por clínica — links,
documentos e prompt-mestre — mais agentes que atuam sobre o sistema da própria clínica.
O motor noturno é o agente embutido que a gente versiona, prende num corpo de regressão
e nunca deixa a clínica quebrar. Em volta dele, a clínica monta os seus.

O que muda é **quem** guarda a inteligência. O que não muda é a disciplina: teto de
cinco no Radar, guarda-corpo em toda mensagem, autonomia por tipo, e todo número em R$
saindo de conta que dá para mostrar na tela. Agente mora dentro desses trilhos e não
consegue alargá-los.

---

## Doze regras que não se negociam

Estão espalhadas pelo spec, então ficam juntas aqui. As cinco últimas nasceram com a
base de IA, em 2026-08-21.

1. **Nenhum acesso a banco fora de `packages/tenancy`.** Regra de lint quebra o build.
2. **`SET LOCAL` dentro de transação explícita, sempre.** `SET` sem `LOCAL` sob PgBouncer em modo transação vaza dado entre clínicas em silêncio. O teste da Task 8 existe só para isso.
3. **Token primeiro, componente depois.** `core.css` é a fonte da verdade. O "tudo tem cara de shadcn" vem de customizar componente em vez de token.
4. **Toda mensagem passa pelo guarda-corpo, inclusive as automáticas.** Não existe parâmetro de bypass.
5. **O filtro de privacidade roda ANTES da chamada ao modelo.** Tratamento sensível nunca chega no prompt. Modelo que sabe do assunto uma hora escorrega.
6. **Autonomia é por tipo de mensagem.** Dinheiro, resultado clínico e reclamação ficam travados para sempre.
7. **Evento do Google nunca vira cliente nem atendimento.** Entra só como bloqueio de horário.
8. **O filtro de privacidade roda também na porta do acervo.** Documento subido pela clínica é caminho novo até o modelo. Classificação na entrada — nada vira recuperável antes de ser classificado. Filtrar na hora de recuperar deixaria o texto sensível numa tabela que um bug de montagem de prompt alcança.
9. **Prompt não concede autonomia.** Prompt de clínica mandando "envie sem perguntar" não faz nada, e a tentativa vai para o log.
10. **Toda capacidade de agente é concedida explicitamente e toda chamada é auditada.** Agente não tem acesso ambiente ao schema; tem lista de ferramenta. **Não existe capacidade `message.send`** — agente redige, o guarda-corpo e o roteamento decidem se sai.
11. **Agente da clínica divide o teto do Radar.** Cinco cartões por dia é do sistema, não de cada agente.
12. **O agente revisor só subtrai e reordena.** Não inventa oportunidade nem mexe no valor em R$. O número mostrado sai sempre da conta determinística.

---

## Design

```
.fabs-orch/design/
  core.css                 ← fonte única de token e componente
  design-system.src.html   ← a página de referência
  mockup.src.html          ← as dez telas
  build.py                 ← junta core.css + Inter e gera out/
  out/                     ← gerado, pronto para publicar
```

```bash
python3 .fabs-orch/design/build.py
```

`core.css` vira `@theme` do Tailwind v4 na Task 4. Inter está embutida em
`assets/fonts/inter.css` porque a Airbnb Cereal é proprietária — o próprio
`DESIGN.md` indica a Inter como substituta na linha 418.

**Paleta de gráfico** (validada nos seis testes, ordem fixa, nunca ciclada):
`#ff385c` · `#2b6fd4` · `#00a396` · `#b57b00` · `#8b3fd4`

---

## Stack decidido

| Camada | Escolha |
|---|---|
| App | Next.js 15 · React 19 · TypeScript |
| Primitivos | Base UI (shadcn trocou o padrão em 03/07/2026) |
| Data/calendário | React Aria só para Calendar e DateField |
| Estilo | Tailwind v4 com `@theme` |
| Tabela | TanStack Table v9 + Virtual |
| Agenda | CSS grid próprio. Schedule-X **adiado** até remarcar-arrastando ser pedido — ver `DECISOES.md` |
| Formulário | React Hook Form + Zod |
| Data | date-fns v4 + `date-fns-tz` |
| Máscara BR | react-imask + validação de CPF própria |
| Banco | Postgres 16, schema por clínica, multi-host |
| Acervo | `pgvector` no schema da clínica. Base vetorial separada exigiria uma segunda história de tenancy, e `withTenant` é a única coisa aqui que não pode ter exceção |
| SQL | Kysely |
| Cobrança | Asaas · **Fiscal** Focus NFe · **Calendário** Google Calendar API v3 |

Descartados com motivo no spec: Mantine, MUI, Chakra, Ant, Radix, FullCalendar Premium, DayPilot, TanStack Form, vanilla-extract, Panda.

---

## O que trava a venda, não a construção

1. **O preço.** "Um número só" está decidido; o número não.
2. **Quem paga a mensagem do WhatsApp** — incluída até uma cota, ou repassada.
3. **PWA ou nativo** no app do profissional — decide na Task 17, com o celular real da clínica.
4. **Canal de venda** — vale conversar com a Copaderma sobre distribuidor de injetável.

---

## Contexto do projeto anterior

O repositório também guarda o projeto de documentos impressos da Ludmilla:
`PRODUCT.print.md`, `scripts/`, `output/`, `tmp/spreadsheets/`. Continua vivo.

`tmp/spreadsheets/` tem exports reais do Belle. São o **corpo de regressão** da Task 28:
roda o Python, roda o TypeScript, e os conjuntos de clientes marcadas têm que bater
exatamente. Paridade primeiro; melhoria nunca no mesmo commit.
