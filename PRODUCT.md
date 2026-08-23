# PRODUCT.md

**register:** product

> O `PRODUCT.md` do projeto anterior — os documentos executivos impressos da Ludmilla — está preservado em `PRODUCT.print.md`. Aquele projeto continua vivo em `scripts/` e `output/`.

## Produto

**Pelevia** é um SaaS multi-clínica para estética avançada no Brasil: harmonização facial, injetáveis, emagrecimento metabólico, corporal e facial.

O que separa ele dos concorrentes cabe numa frase:

> Belle, Trinks e Boulevard são **arquivos** — guardam o que aconteceu e respondem quando perguntado. Pelevia é um **motor** — lê o que aconteceu e empurra a próxima ação.

Todo módulo existe por um de dois motivos: a clínica não opera sem ele, ou ele alimenta a base de IA com o dado de que ela precisa. Nenhum existe porque o concorrente tem.

### A base de IA

**Revisado em 2026-08-21.** O motor deixou de ser o produto inteiro e virou o primeiro
morador dele.

Embaixo de tudo há um **acervo por clínica**: links, documentos e um prompt-mestre que
todo agente herda. Em cima dele ficam os **agentes**. Uns são nossos — o motor noturno,
o revisor da fila, a narrativa do mês —, versionados, testados contra planilha real e
não editáveis. Outros a clínica cria: responder dúvida de preço, conferir estoque antes
de agendar.

Agente da clínica herda o acervo e os trilhos, e **não consegue afrouxar nenhum dos
dois**. Prompt não concede autonomia. Capacidade é concedida uma a uma e auditada. Não
existe "mandar mensagem" como capacidade: o agente redige, e quem decide se sai é o
guarda-corpo.

O que isso muda é **quem guarda a inteligência**. O que não muda é a disciplina abaixo.

### O motor, em duas camadas

**Piloto automático** carrega o previsível e roda invisível: confirmação de horário, "tá na hora de voltar" calculado pelo ciclo de cada procedimento, aniversário, retorno do dia 3, vaga de última hora para a lista de espera. Ninguém olha.

**Radar** carrega o que exige julgamento humano, com teto duro de **cinco cartões por dia**. Cliente valiosa que sumiu, automática que não teve resposta duas vezes, cliente nova dentro da janela crítica de 30 dias, crédito de plano parado.

A regra que faz o desenho funcionar: **o Radar encolhe com o uso.** Tipo de mensagem aprovado sem edição dezenas de vezes desce para a camada automática e some da vista. Fila que cresce é sinal de que o mecanismo quebrou.

## Usuários

Três pessoas usam o produto e nenhuma delas é analista.

**Sirlene, recepção.** Está de pé no balcão, telefone tocando, cliente esperando. Abre o Radar de manhã e precisa resolver cinco cartões em **menos de 10 segundos cada**. É ela quem aprova, edita ou recusa toda mensagem que sai. Se a tela exige atenção que ela não tem, ela para de abrir — e o produto morre em silêncio.

**Ludmilla, dona.** Lê entre atendimentos, em blocos de 5 minutos. Quer saber o que fazer e quanto vale, nessa ordem. No fim do mês quer o número explicado em português com a conta ao lado, não um gráfico.

**Tainá, profissional.** Usa só o celular, entre um atendimento e outro. Precisa de três coisas: quem é a próxima, o que vai fazer, e marcar que fez. **Marcar como feito é o gesto mais importante do produto inteiro** — é dele que sai a data que o motor usa para calcular quando a cliente precisa voltar. Tudo além disso é peso no bolso.

Quem assina o contrato é a Ludmilla. Quem determina se o produto vive é a Sirlene.

## Tom

Direto, adulto, sem entusiasmo de vendedor.

- **Todo número mostra a conta.** "R$ 1.200" nunca aparece sozinho: aparece com "R$ 1.500 de ticket médio × 80% de chance de voltar".
- **Estimativa é rotulada como estimativa.** Sempre.
- **Nunca promete resultado**, clínico ou financeiro. Não é escolha de estilo: a Resolução CFM 2.336/2023 proíbe, e a IA que escreve mensagem tem guarda-corpo para isso.
- Nome as coisas como a clínica nomeia. "Cliente sumiu", não "churn". "Tá na hora de voltar", não "recall".

## Anti-referências

**Spa de luxo.** Creme, serifa fina, dourado com brilho, letterspacing largo, "sua beleza é única". É o reflexo óbvio da categoria e está proibido.

**Painel que só relata.** Número grande, gráfico bonito, e nada para fazer. Se a tela informa sem oferecer a próxima ação, ela falhou.

**Belle Software.** Módulo avulso pago (WhatsApp R$229 + BI R$150 + automação R$150) e multa de 50% do contrato para cancelar. Preço é um número só. Não existe multa.

**Fresha.** Comissão de 20% cobrada sobre cliente que a dona jura ter vindo por indicação. Foi a reclamação mais raivosa que a pesquisa encontrou. Nada é cobrado sem a clínica entender de onde veio.

**RepeatMD.** Contrato de 4 anos, 90 dias de aviso para cancelar, clínica pagando US$700/mês sem usar. **Exportar todo o dado é grátis, self-service e disponível desde o primeiro dia.** Retenção se ganha, não se prende.

**Chat como interface principal.** Nenhum CRM sério de 2026 opera por conversa. O Attio, o mais IA-nativo do mercado, deliberadamente não deixa você perguntar em linguagem natural. Falar com o sistema é atalho, nunca caminho.

## Princípios

**Ação antes de análise.** A primeira tela diz o que fazer hoje, não o que aconteceu no trimestre.

**A fila é curta por construção.** Cinco cartões, teto duro. O que vira rotina desce para a automação e desaparece. Se sobra fila todo dia, o produto está quebrado, não ocupado.

**Autonomia é por tipo de mensagem, nunca por confiança geral.** Confirmar horário ganha piloto automático em semanas. Falar de dinheiro, de resultado de procedimento ou de reclamação fica travado para sempre, não importa quantas vezes a IA acerte.

**A máquina nunca decide sozinha o que é irreversível.** Preencher campo roda solto. Mandar mensagem para uma pessoa real passa por gente, ou por um tipo que já provou centenas de vezes que não erra.

**Dado específico e correto é o que faz a mensagem funcionar** — e dado específico e errado é o que destrói a confiança na hora. Por isso todo cartão mostra a evidência: qual procedimento, qual data, qual profissional. Não é decoração, é o que a recepção confere antes de aprovar.

**Privacidade acima de conversão.** Tratamento ligado a medicamento, gordura, emagrecimento ou região íntima **nunca é citado na mensagem** — vira "como você está". Mensagem de WhatsApp aparece na tela de bloqueio e pode ser lida por outra pessoa. Isso não é lei, é respeito, e é trava dura no código.

**E vale na entrada, não só na saída.** Documento que a clínica sobe para o acervo é um
caminho novo até o modelo. Uma tabela de preço tudo bem; um PDF de protocolo com o nome
de três pacientes nos exemplos não — e quem sobe não vai reparar. Por isso a
classificação acontece na porta: nada fica recuperável antes de ser lido e classificado,
e o que for sensível é dito na tela com o motivo, em vez de sumir sem explicação.

**A tela é ferramenta.** Quem opera oito horas por dia não quer assistir animação, não quer caçar ícone e não quer aprender metáfora nova. Se atrapalha quem está de pé no balcão, o layout falhou.

## Visual

`DESIGN.md` é a autoridade. Canvas branco, Rausch `#ff385c` como voltagem única, forma macia (8 / 14 / 20 / 32 / pílula), uma camada de sombra no sistema inteiro, pesos de display modestos em 500 e 600.

Os tokens vivem em `.fabs-orch/design/core.css`, que vira `@theme` do Tailwind v4. **Token primeiro, componente depois** — sempre nessa ordem.
