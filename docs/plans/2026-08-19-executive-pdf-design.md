# Design — PDF executivo Belle

## Objetivo

Produzir um relatório estratégico de 7–9 páginas para a proprietária da LUDMILLA RABELO ESTÉTICA AVANÇADA. O documento deve condensar o resumo executivo, os highlights financeiros, os insights de marketing e agenda e o plano de 90 dias. Não haverá nomes, telefones, CPFs ou lista nominal de clientes.

## Direção visual

O PDF seguirá a linguagem da skill `frontend-design`: base dark rica (`#090d12` e `#111820`), tipografia geométrica para títulos, mono para rótulos e indicadores, acentos em ciano, dourado, coral e verde. A densidade será alta, mas legível, com cards de KPI, bento grids, bordas inferiores coloridas, pequenos gráficos e chamadas executivas. Como o destino é impressão/PDF, animações e hovers serão substituídos por contraste, ritmo editorial e hierarquia visual estática. Cada página terá cabeçalho, número e indicação de confidencialidade.

## Estrutura

1. Capa e tese central.
2. Resumo executivo e prioridades.
3. Highlights financeiros e meios de pagamento.
4. Marketing, atribuição e mix de demanda.
5. Agenda, comparecimento e retenção.
6. Oportunidades estratégicas e riscos.
7. Plano de 90 dias.
8. Painel de indicadores e metodologia.

## Dados e componentes

Os valores virão dos três relatórios já exportados do Belle e das métricas consolidadas no script analítico existente. Gráficos serão SVGs inline, evitando dependências externas e falhas de carregamento. O HTML terá páginas A4 fixas, regras `@page`, prevenção de quebras internas em cards e cores preservadas na impressão.

## Validação

O HTML será renderizado em navegador headless e exportado para PDF. A validação verificará: existência e tamanho do arquivo, número de páginas, extração de texto, ausência de dados pessoais, presença dos indicadores essenciais, dimensões A4 e inspeção visual das páginas renderizadas como imagens. Caso haja estouro ou conteúdo cortado, serão ajustados tipografia e espaçamento antes da entrega.
