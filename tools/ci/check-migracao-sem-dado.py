#!/usr/bin/env python3
"""Migração cria estrutura. Não semeia dado.

Um schema recém-provisionado tem que nascer **vazio**. Se a migração insere
uma linha — a configuração padrão do motor, o agente embutido — o schema
nasce com dado, e restaurar um export dentro dele bate no `unique` da linha
que a plataforma semeou. A saída seria apagar tabelas antes de restaurar, e
metade delas é append-only por gatilho: `DELETE` é recusado por desenho.

Aconteceu duas vezes em 2026-08-24, com `engine_settings` e com o agente
gestor. Nos dois casos o typecheck passou, o teste unitário passou, e quem
reclamou foi `export.integration.test.ts` — que só roda com banco de pé.

Onde a primeira linha deve nascer: no primeiro uso, com `on conflict do
nothing` (veja `garantirAgenteEmbutido`), ou no caminho de escrita da tela.
"""

import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MIGRACOES = RAIZ / "packages/db/migrations"

ESCRITA = re.compile(r"\b(insert\s+into|update\s+\w+\s+set|copy\s+\w+\s+from)\b", re.I)

erros = []
for arquivo in sorted(MIGRACOES.rglob("*.ts")):
    for n, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), 1):
        # `update ... set` dentro de um backfill de coluna nova é legítimo: ele
        # preenche o que já existe em vez de criar linha. O que não pode é nascer
        # linha onde não havia nenhuma.
        if re.search(r"\binsert\s+into\b", linha, re.I):
            erros.append(f"{arquivo.relative_to(RAIZ)}:{n}: {linha.strip()[:80]}")

if erros:
    print("migração semeando dado: schema provisionado tem que nascer vazio\n")
    for e in erros:
        print(f"  {e}")
    print("\nMova a linha para o primeiro uso (on conflict do nothing) ou para a tela.")
    sys.exit(1)

print("migração sem dado: ok")
