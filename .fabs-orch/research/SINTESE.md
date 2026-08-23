# Síntese de pesquisa de mercado — 2026-08-20

Base: 5 relatórios de pesquisa web (med spas internacionais, UX de AI-first CRM, UX de aprovação de mensagens, retenção/recall, Brasil + regulação + comercial).

---

## 1. O achado central

**Nenhum dos 15 softwares internacionais de med spa pesquisados tem uma tela de "oportunidades do dia" / next best action com priorização dinâmica.**

O estado da arte internacional é o **Boulevard**: aba Marketing → "Automated Campaigns" com **5 cartões fixos liga/desliga**:

| Cartão | O que faz |
|---|---|
| Fill Slow Days | promove vagas dos próximos 7 dias quando a disponibilidade passa de um limiar |
| Last-Minute Openings | vagas dos próximos 2 dias |
| Reminder to Book | lembrete de reagendamento X dias após o último atendimento (0–100 dias) |
| Rescue Lost Clients | reativação entre 100 dias e 15 semanas de inatividade |
| Birthday Message | configurável (no dia até 4 semanas antes) |

Mangomint e Pabau usam o modelo de duas telas: campanha manual + automação por evento ("Flows" / "Automations").

Fonte: https://support.boulevard.io/en/articles/10068551-automated-campaigns-overview-setup

### Leitura honesta desse achado

O vazio pode significar duas coisas opostas:
1. **Oportunidade** — ninguém ocupou o conceito.
2. **Aviso** — automação invisível não pede atenção diária; uma fila pede. Fila que ninguém abre é feature morta.

**Conclusão de design:** não é fila *em vez de* automação. É automação para o previsível (roda sozinha, ninguém olha) + fila apenas para o que exige julgamento humano. A fila precisa ser curta por construção.

---

## 2. UX de IA — o que venceu e o que morreu

Fonte: pesquisa sobre Attio, Folk, Day.ai, Twenty, Clay, HubSpot Breeze, Agentforce, Intercom Fin, Sierra, Lindy, Linear.

- **Chat como interface principal de operação perdeu.** Nenhum CRM sério opera por chat. O Attio — o CRM mais "AI-native" do mercado — deliberadamente NÃO oferece consulta em linguagem natural; você monta filtro no builder visual.
- **O padrão vencedor:** IA embutida no dado (campos que se auto-preenchem, resumos automáticos) + automação em background + resultado aparecendo na UI estruturada que já existe.
- **Autonomia é função do raio de dano**, não da confiança no usuário. Ação interna e reversível (preencher campo) roda sozinha. Ação irreversível e para fora (mandar mensagem, cobrar) exige preview/aprovação.
- **"Next Best Action"** é o nome formal do padrão de fila. Maduro em enterprise (Salesforce, Dynamics). Não existe em SaaS de PME.
- **Referência de UX de fila:** Linear Triage — tudo cai numa caixa neutra, humano aceita/recusa/adia, nada se auto-processa.

## 3. UX de aprovação de mensagem gerada por IA

- **No nicho de clínicas, o padrão hoje é template fixo + gatilho por evento.** Ninguém gera texto livre com IA e pede aprovação item a item. Nosso desenho é mais sofisticado e mais arriscado que o padrão do próprio setor — a referência de UX vem de fora (Intercom Copilot, Zendesk Copilot).
- **Padrão de cartão ("decision packet"):** ação proposta em linguagem simples + motivo da IA + confiança ligada a incerteza concreta + fontes consultadas (qual atendimento/data/procedimento) + delta quando edita algo + controles aprovar/editar/rejeitar sem trocar de tela. Alvo: **menos de 10 segundos por item**.
- **Autopilot por TIPO de ação, não por usuário.** Um tipo vira candidato a automático quando atinge ~99% de aprovação ao longo de centenas de revisões. Ação de alto risco fica travada para sempre, independentemente do histórico.
- **Não declarar "escrito por IA" ao paciente.** Estudo (arXiv 2311.15544): rotular piora a avaliação da mensagem e não muda a decisão de responder. O que move resposta é dado específico e correto do paciente — que é exatamente o que a revisão humana existe para garantir.
- **Salvaguardas mínimas:** opt-in armazenado, opt-out de um toque respeitado na hora, janela de horário (9h–21h), frequência máxima semanal/quinzenal para promocional, rate limit e aquecimento de número, dedup (não dois contatos no mesmo dia), blocklist de temas sensíveis que força revisão manual, handoff humano.

## 4. Mecânica de receita — o que move o número

| Achado | Número | Fonte |
|---|---|---|
| Rebooking na saída separa clínica rica de pobre | 69% → US$3,22M/ano · 54% → US$1,78M · 40% → US$1,04M | RevSharrk / Boulevard / AmSpa |
| A 2ª visita é o ponto de virada de lealdade | 1 visita: 37% de chance de sumir · 2+ visitas: 4% | RevSharrk |
| Janela crítica do cliente novo | sem reagendar em 30 dias → só 20% volta algum dia | RevSharrk |
| Resgate precoce vale 3x | win-back em até 30 dias recupera ~19%; após 60 dias, ~1/3 disso | AmSpa |
| Churn é relacionamento, não preço | 68% "não me senti valorizado / nunca fizeram follow-up" · 14% preço | RevSharrk (origem primária incerta) |
| Concentração de receita | ~42% dos clientes voltam mais de 1x/ano e geram ~80% da receita | RevSharrk |
| Membership | membros visitam 2,9x mais e gastam +35% por visita | Zenoti |
| No-show | 17–22% típico; lembrete em 3 toques leva a 8–12% em 60 dias | Regulr |
| Lista de espera | preenche 40–50% dos cancelamentos de última hora | Automeit |

### Intervalos clínicos de retorno (base do motor "hora de voltar")

| Procedimento | Intervalo |
|---|---|
| Toxina botulínica | 3–4 meses (mínimo 12 semanas) |
| Preenchimento HA | 4–6 meses (retoque com ~70% do volume restante) |
| Bioestimulador (Sculptra/Radiesse) | série de 2–3 sessões a cada 4–6 semanas; efeito 18–24 meses |
| Skinbooster | série mensal |
| Laser / IPL | 2–3 sessões a cada 3–4 semanas |
| Peeling químico | ~4 semanas |
| Microagulhamento | 6+ sessões a cada 4–6 semanas; manutenção 2–3x/ano |
| Criolipólise | mínimo 2 sessões, 4–8 semanas |
| GLP-1 (semaglutida/tirzepatida) | **semanal contínuo** — é lembrete de aplicação, não de reagendamento |

Gatilho de contato: **10–15 dias antes do fim do ciclo**, não depois.

## 5. Brasil — concorrência e brecha comercial

| Player | Preço | IA |
|---|---|---|
| Trinks (grupo Stone) | R$89–249/mês flat (R$65 no anual) | **Lucy.IA** — agenda, confirma e recupera cliente por WhatsApp. Add-on. |
| Belle Software | base sob consulta + add-ons: WhatsApp R$229, BI R$150, Automação R$150, Assinatura R$45, NFS-e R$70, NFC-e R$90, Biometria R$90, Cashback R$50 | mencionada, sem detalhe |
| Feegow | R$129–249 por profissional | certificação SBIS 2021 v5.2 |
| iClinic | a partir de R$399/mês | assinatura digital inclusa |
| Amplimed | a partir de R$89/profissional | prontuário + IA integrados |

- **Belle cobra multa de 50% do saldo do contrato em caso de cancelamento antecipado.** Barreira de saída explícita, publicada no site.
- **Só de add-ons "essenciais" (WhatsApp + BI + Automação) o Belle custa R$529/mês** em cima da base.
- **Nenhum player brasileiro se posiciona como IA-first em estética.** A Trinks tem Lucy.IA e é o mais próximo. Espaço em aberto.
- **Ninguém no Brasil cobra por resultado** nesse nicho. Espaço em branco confirmado.
- **Churn de SaaS para PME de serviço no Brasil: 3–7% ao mês** (36–76%/ano). É o número mais perigoso do negócio.
- Mercado: 380 mil a 1,05 milhão de estabelecimentos no CNAE 9602-5/02, mas **o CNAE não separa clínica de harmonização de manicure MEI**. Não existe fonte pública com o corte por porte.
- Agência de marketing para clínica: R$1.500–4.000/mês. É contra esse orçamento que o produto compete, não contra o software.

## 6. Regulação — o que trava

- **Prontuário estético é dado sensível** (LGPD art. 5º II). Base legal e consentimento pelo art. 11.
- **DPO formal não é obrigatório** para agente de pequeno porte (Res. ANPD 2/2022), mas canal com o titular e política de governança são.
- **Prontuário obrigatório só para profissional regulado** (CFM/COFEN/CFBio). Esteticista puro não tem a obrigação — mas manter é proteção jurídica.
- **Certificação SBIS-CFM só é necessária para eliminar o papel por completo.** NGS3 exige ICP-Brasil. Custo alto, não divulgado. Fora do MVP.
- **Retenção de prontuário médico: 20 anos** a partir do último registro (Res. CFM 1.821/2007).
- **Aceite eletrônico simples é sustentável em juízo** (MP 2.200-2 art. 10 §2º + Lei 14.063/2020). STJ (3ª Turma) já validou assinatura fora da ICP-Brasil, chamando a exigência de "formalismo excessivo". Exige trilha de evidências: identidade, IP, timestamp, hash, imutabilidade.
- **Publicidade (Res. CFM 2.336/2023):** antes/depois só anonimizado, sem edição, com finalidade educativa e **sem caráter promocional**. Proibido sempre: promessa de resultado, garantia de cura, linguagem sensacionalista, comparação depreciativa. **A IA que escreve mensagem precisa de guarda-corpo para isso.**
- **WhatsApp não-oficial:** Meta intensificou banimento em 2026 (estimativa de mercado: 40–60% das contas afetadas no Q1/2026, ban definitivo sem recurso). O próprio Belle tem caso público de cliente com número banido permanentemente pela integração deles.
- **API oficial:** Marketing R$0,35/msg, Utility R$0,21/msg, Service (janela de 24h) grátis. Fee de BSP R$0,02–0,15/conversa.
- **NFS-e:** Focus NFe a partir de R$109/mês (200 docs), +3.000 municípios. Não construir do zero.

---

## Lacunas conhecidas

- Nº de clínicas de estética avançada no Brasil segmentado por porte — não existe fonte pública.
- Faturamento do mercado de **serviços** estéticos no BR — só estimativas de imprensa conflitantes (o dado da ABIHPEC é de produto, não serviço).
- CAC e churn específicos do nicho no Brasil.
- UX exata do "Smart Marketing" da Zenoti (página de ajuda retornou 403).
- Programa formal de parceria entre distribuidor de injetável e software de gestão no Brasil.
