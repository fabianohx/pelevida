#!/usr/bin/env python3
"""Rota pública é decisão, não descuido.

Não existe middleware neste projeto. A autenticação do `apps/web` mora no
layout de `app/(app)/`, e tudo que fica **fora** desse grupo é servido sem
sessão. Criar um diretório no lugar errado publica a tela na internet, e o
sintoma é silêncio: a página funciona.

Por isso a lista abaixo é fixa. Acrescentar uma entrada é uma decisão que
alguém escreve aqui e defende na revisão; esquecer de acrescentar é um erro
que o CI pega.

Duas formas de estar protegido aparecem na lista: o layout do grupo (o caso
do `apps/web`) e a checagem à mão em cada arquivo (o caso do `apps/pro`, que
não tem layout de grupo). A segunda é mais frágil por natureza — depende de
alguém lembrar — e é por isso que ela precisa estar escrita aqui.
"""

import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]

PERMITIDAS = {
    # apps/web
    "(app)": "o app, atrás de exigirClinica no layout do grupo",
    "(auth)": "login e escolha de clínica — precisa ser alcançável sem sessão",
    "api": "handlers que conferem a sessão à mão, um por um",
    "design": "a página de tokens; não toca em dado de clínica",
    "c": "consentimento de contato; protegido pelo token de 32 bytes da URL",
    # apps/pro — sem layout de grupo, cada arquivo chama comoProfissional
    "(pro)": "todas as páginas chamam comoProfissional; não há layout que faça por elas",
    "arquivo": "serve foto clínica e confere a clínica da sessão contra o prefixo da chave",
}

erros = []
for app in sorted(RAIZ.glob("apps/*/app")):
    for filho in sorted(app.iterdir()):
        if not filho.is_dir() or filho.name in PERMITIDAS:
            continue
        erros.append(f"{filho.relative_to(RAIZ)}")

if erros:
    print("rota pública não declarada: fora de (app) não há autenticação\n")
    for e in erros:
        print(f"  {e}")
    print("\nMova para dentro de (app), ou acrescente à lista em tools/ci/check-rota-publica.py")
    print("dizendo por que ela pode ser pública.")
    sys.exit(1)

print(f"rota pública: ok ({len(PERMITIDAS)} declaradas)")
