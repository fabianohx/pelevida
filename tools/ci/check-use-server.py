#!/usr/bin/env python3
"""Arquivo `"use server"` só pode exportar função async.

Exportar uma constante de um arquivo de Server Actions compila, passa no
`tsc` e no lint, e **derruba a página em tempo de execução** com "A use
server file can only export async functions". Não é uma regra do
TypeScript — é do Next — então nenhuma das duas ferramentas a conhece.

Aconteceu em 2026-08-24 com um `export const MAX_BYTES` na tela do acervo.
A tela abriu em branco com um erro de servidor, depois de typecheck e lint
verdes.
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
# Exportação que não começa com `async function` nem é um `export type`.
EXPORTA = re.compile(r"^export\s+(?!(?:async\s+function|type\s|interface\s))(\w+)", re.M)

erros = []
for arquivo in sorted(RAIZ.glob("apps/*/app/**/*.ts")):
    texto = arquivo.read_text(encoding="utf-8")
    if not texto.lstrip().startswith(('"use server"', "'use server'")):
        continue
    for m in EXPORTA.finditer(texto):
        linha = texto[: m.start()].count("\n") + 1
        erros.append(f"{arquivo.relative_to(RAIZ)}:{linha}: export {m.group(1)} …")

if erros:
    print('use server: exportação que não é função async nem tipo\n')
    for e in erros:
        print(f"  {e}")
    print("\nMova a constante para fora do arquivo de ações, ou tire o `export`.")
    sys.exit(1)

print("use server: ok")
